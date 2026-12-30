<?php

declare(strict_types=1);

namespace OCA\PlainShowPhoto\Service;

use OC\User\NoUserException;
use OCA\PlainShow\Service\Albums;
use OCP\DB\Exception as DbException;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IAppData;
use OCP\Files\IRootFolder;
use OCP\Files\NotFoundException;
use OCP\Files\SimpleFS\ISimpleFile;
use OCP\Files\SimpleFS\ISimpleFolder;
use OCP\IDBConnection;
use RuntimeException;
use Throwable;

/**
 * Photo edits: a recipe (JSON) per file with a revision that goes up on every
 * save, the AI masks it uses and a finished preview, all made by the person's
 * own device. The original file is not touched.
 *
 * Everything lies with the photo's owner in Cloud's data folder, next to their
 * files: <owner>/photo_edits/<file id>/. The database only holds the revision
 * and where the recipe is ("<owner>/<name>.json"). Photos on storage without an
 * owner's folder use the app's own data folder ("/<name>.json").
 */
class Edits {
    public const MAX_RECIPE = 4 * 1024 * 1024;
    public const FOLDER = 'photo_edits';
    private const TABLE = 'plainshow_photo_edits';
    public const MASK_LIMIT = 12 * 1024 * 1024;

    public function __construct(
        private IDBConnection $db,
        private IRootFolder $root,
        private IAppData $data,
        private Albums $albums,
    ) {
    }

    /** A photo this person may see: their own or shared with them, or in an album they can open. */
    public function readable(string $account, int $fileId, int $album = 0): File {
        $file = $this->root->getUserFolder($account)->getFirstNodeById($fileId);
        if ($file instanceof File && $file->isReadable()) {
            return $file;
        }
        if ($album > 0) {
            return $this->albums->file($account, $album, $fileId);
        }
        throw new RuntimeException('No such photo.');
    }

    /** Editing needs write access to the file itself; seeing it in an album is not enough. */
    public function writable(string $account, int $fileId): File {
        foreach ($this->root->getUserFolder($account)->getById($fileId) as $file) {
            if ($file instanceof File && $file->isUpdateable()) {
                return $file;
            }
        }
        throw new RuntimeException('You can view this photo, but not edit it.');
    }

    /** @return array{revision: int, recipe: mixed, preview: int} revision 0 without edits */
    public function get(int $fileId): array {
        // Another device may save between the two reads, which replaces the recipe's file.
        for ($try = 0; $try < 3; $try++) {
            $row = $this->row($fileId);
            if ($row === null) {
                return ['revision' => 0, 'recipe' => null, 'preview' => 0];
            }
            $recipe = str_starts_with($row['recipe'], '{') ? $row['recipe'] : $this->read($fileId, basename($row['recipe']), $row);
            if ($recipe !== null) {
                // Objects stay objects: an empty {} must not come back as [].
                return ['revision' => $row['revision'], 'recipe' => json_decode($recipe), 'preview' => $row['preview']];
            }
        }
        throw new RuntimeException('These edits could not be read.');
    }

    /**
     * Saves when $base is still the newest revision. Otherwise nothing is
     * written and null is returned: the device merges and tries again.
     */
    public function save(int $fileId, int $base, string $recipe): ?int {
        $decoded = strlen($recipe) <= self::MAX_RECIPE ? json_decode($recipe) : null;
        if (!is_object($decoded) || !is_object($decoded->settings ?? null) || !is_object($decoded->masks ?? null)) {
            throw new RuntimeException('These edits could not be read.');
        }
        $before = $this->row($fileId);
        if (($before['revision'] ?? 0) !== $base) {
            return null;
        }
        $owner = $this->follow($fileId, $before);
        // A new name each time: two devices saving at once never write the same file.
        $name = bin2hex(random_bytes(8)) . '.json';
        $this->write($this->folder($owner, $fileId, true), $name, $recipe);
        $saved = false;
        try {
            $saved = $this->point($fileId, $base, "$owner/$name");
        } finally {
            $old = $saved ? ($before['recipe'] ?? '{') : $name;
            if (!str_starts_with($old, '{')) {
                $this->drop($fileId, basename($old), $before);
            }
        }
        if ($saved) {
            $this->sweep($this->folder($owner, $fileId), $decoded);
        }
        return $saved ? $base + 1 : null;
    }

    /** Removes masks and depth maps no edit uses any more. New ones stay: they arrive before the edit that names them. */
    private function sweep(Folder|ISimpleFolder|null $folder, object $recipe): void {
        try {
            $used = [];
            foreach (['fx.depth' => 'depth.png', 'fx.surface' => 'surface.png', 'detail.aiFor' => 'clean.jpg'] as $key => $name) {
                if (!empty($recipe->settings->{$key})) {
                    $used[$name] = true;
                }
            }
            foreach ((array)$recipe->masks as $mask) {
                foreach ($mask->parts ?? [] as $part) {
                    $used[($part->id ?? '') . '.png'] = true;
                }
            }
            foreach ($folder?->getDirectoryListing() ?? [] as $file) {
                if ((str_ends_with($file->getName(), '.png') || $file->getName() === 'clean.jpg') && !isset($used[$file->getName()]) && $file->getMTime() < time() - 86400) {
                    $file->delete();
                }
            }
        } catch (Throwable) {
            // The edit is saved; the next one tries again.
        }
    }

    /** Makes a stored recipe the next revision, unless another device was first. */
    private function point(int $fileId, int $base, string $place): bool {
        $q = $this->db->getQueryBuilder();
        if ($base === 0) {
            try {
                $q->insert(self::TABLE)->values([
                    'file_id' => $q->createNamedParameter($fileId, IQueryBuilder::PARAM_INT),
                    'revision' => $q->createNamedParameter(1, IQueryBuilder::PARAM_INT),
                    'recipe' => $q->createNamedParameter($place),
                    'changed' => $q->createNamedParameter(time(), IQueryBuilder::PARAM_INT),
                    'preview' => $q->createNamedParameter(0, IQueryBuilder::PARAM_INT),
                ])->executeStatement();
                return true;
            } catch (DbException $error) {
                if ($error->getReason() === DbException::REASON_UNIQUE_CONSTRAINT_VIOLATION) {
                    return false;
                }
                throw $error;
            }
        }
        return $q->update(self::TABLE)
            ->set('revision', $q->createNamedParameter($base + 1, IQueryBuilder::PARAM_INT))
            ->set('recipe', $q->createNamedParameter($place))
            ->set('changed', $q->createNamedParameter(time(), IQueryBuilder::PARAM_INT))
            ->where($q->expr()->eq('file_id', $q->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)))
            ->andWhere($q->expr()->eq('revision', $q->createNamedParameter($base, IQueryBuilder::PARAM_INT)))
            ->executeStatement() === 1;
    }

    /**
     * Which of these files have edits, for badges, previews and live updates.
     *
     * @param list<int> $fileIds
     * @return array<int, array{revision: int, preview: int}>
     */
    public function states(array $fileIds): array {
        $out = [];
        foreach (array_chunk(array_values(array_unique($fileIds)), 500) as $chunk) {
            $q = $this->db->getQueryBuilder();
            $rows = $q->select('file_id', 'revision', 'preview')->from(self::TABLE)
                ->where($q->expr()->in('file_id', $q->createNamedParameter($chunk, IQueryBuilder::PARAM_INT_ARRAY)))
                ->executeQuery();
            while ($row = $rows->fetchAssociative()) {
                $out[(int)$row['file_id']] = ['revision' => (int)$row['revision'], 'preview' => (int)$row['preview']];
            }
        }
        return $out;
    }

    /** Back to no edits, as a new revision so every device notices. */
    public function clear(int $fileId): void {
        do {
            $now = $this->row($fileId)['revision'] ?? 0;
        } while ($now > 0 && $this->save($fileId, $now, '{"version":1,"settings":{},"masks":{}}') === null);
        $q = $this->db->getQueryBuilder();
        $q->update(self::TABLE)->set('preview', $q->createNamedParameter(0, IQueryBuilder::PARAM_INT))
            ->where($q->expr()->eq('file_id', $q->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)))->executeStatement();
    }

    /** The finished picture for a revision. A late one for an older revision is dropped. */
    public function savePreview(int $fileId, int $revision, string $jpeg, bool $small = false): bool {
        if (!str_starts_with($jpeg, "\xff\xd8\xff") || strlen($jpeg) > 12 * 1024 * 1024) {
            throw new RuntimeException('The preview could not be read.');
        }
        if (($this->row($fileId)['revision'] ?? 0) !== $revision) {
            return false;
        }
        $this->put($fileId, $small ? 'small.jpg' : 'preview.jpg', $jpeg);
        if ($small) {
            return true; // sent first; the large one makes both count
        }
        $q = $this->db->getQueryBuilder();
        return $q->update(self::TABLE)->set('preview', $q->createNamedParameter($revision, IQueryBuilder::PARAM_INT))
            ->where($q->expr()->eq('file_id', $q->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)))
            ->andWhere($q->expr()->eq('revision', $q->createNamedParameter($revision, IQueryBuilder::PARAM_INT)))
            ->executeStatement() === 1;
    }

    public function preview(int $fileId, bool $small = false): ?string {
        return ($this->row($fileId)['preview'] ?? 0) > 0 ? $this->read($fileId, $small ? 'small.jpg' : 'preview.jpg') : null;
    }

    public function saveMask(int $fileId, string $part, string $png): void {
        if (!preg_match('/^[0-9a-z-]{1,40}$/D', $part) || !str_starts_with($png, $part === 'clean' ? "\xff\xd8\xff" : "\x89PNG") || strlen($png) > self::MASK_LIMIT) {
            throw new RuntimeException('The mask could not be read.');
        }
        $this->put($fileId, self::maskFile($part), $png);
    }

    public function mask(int $fileId, string $part): ?string {
        return preg_match('/^[0-9a-z-]{1,40}$/D', $part) ? $this->read($fileId, self::maskFile($part)) : null;
    }

    /** The photo without its noise is kept beside the masks, as a JPEG. */
    private static function maskFile(string $part): string {
        return $part === 'clean' ? 'clean.jpg' : "$part.png";
    }

    /** Drops the edits of a file that no longer exists. */
    public function forget(int $fileId): void {
        // A move to another storage also reports the file as removed, while its id lives on.
        $q = $this->db->getQueryBuilder();
        $alive = $q->select('fileid')->from('filecache')
            ->where($q->expr()->eq('fileid', $q->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)))
            ->executeQuery()->fetchOne();
        if ($alive !== false) {
            return;
        }
        $row = $this->row($fileId);
        $q = $this->db->getQueryBuilder();
        $had = $q->delete(self::TABLE)->where($q->expr()->eq('file_id', $q->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)))->executeStatement();
        if ($had > 0) {
            foreach ($this->places($fileId, $row) as $owner) {
                try {
                    $this->folder($owner, $fileId)?->delete();
                } catch (Throwable) {
                    // Gone already, together with its owner.
                }
            }
        }
    }

    /** @return array{revision: int, recipe: string, preview: int}|null */
    private function row(int $fileId): ?array {
        $q = $this->db->getQueryBuilder();
        $row = $q->select('revision', 'recipe', 'preview')->from(self::TABLE)
            ->where($q->expr()->eq('file_id', $q->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)))
            ->executeQuery()->fetchAssociative();
        return $row === false ? null : ['revision' => (int)$row['revision'], 'recipe' => (string)$row['recipe'], 'preview' => (int)$row['preview']];
    }

    /** Whose folder the photo itself is in, or '' when it is on another storage. */
    private function owner(int $fileId): string {
        $q = $this->db->getQueryBuilder();
        $storage = (string)$q->select('s.id')->from('filecache', 'f')
            ->innerJoin('f', 'storages', 's', $q->expr()->eq('f.storage', 's.numeric_id'))
            ->where($q->expr()->eq('f.fileid', $q->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)))
            ->executeQuery()->fetchOne();
        return str_starts_with($storage, 'home::') ? substr($storage, 6) : '';
    }

    /**
     * The folders to look in: where the recipe is, the owner's, and the app's
     * own data folder (which version 0.1.1 used for everything).
     *
     * @return list<string>
     */
    private function places(int $fileId, ?array $row): array {
        $stored = $row !== null && !str_starts_with($row['recipe'], '{') ? [explode('/', $row['recipe'], 2)[0]] : [];
        return array_values(array_unique([...$stored, $this->owner($fileId), '']));
    }

    /** Where to save now. The edits move along when the photo got another owner. */
    private function follow(int $fileId, ?array $row): string {
        $owner = $this->owner($fileId);
        $last = $this->places($fileId, $row)[0];
        if ($owner === '' || $last === '' || $last === $owner) {
            return $owner;
        }
        try {
            $from = $this->folder($last, $fileId);
            if ($from instanceof Folder && $this->folder($owner, $fileId) === null) {
                $this->child($this->root->getUserFolder($owner)->getParent(), self::FOLDER, true);
                $from->move("/$owner/" . self::FOLDER . "/$fileId");
            }
            return $owner;
        } catch (Throwable) {
            return $last;
        }
    }

    private function folder(string $owner, int $fileId, bool $make = false): Folder|ISimpleFolder|null {
        if ($owner !== '') {
            $all = $this->child($this->root->getUserFolder($owner)->getParent(), self::FOLDER, $make);
            return $all === null ? null : $this->child($all, (string)$fileId, $make);
        }
        try {
            return $this->data->getFolder((string)$fileId);
        } catch (NotFoundException) {
            return $make ? $this->data->newFolder((string)$fileId) : null;
        }
    }

    private function child(Folder $in, string $name, bool $make): ?Folder {
        try {
            $node = $in->get($name);
        } catch (NotFoundException) {
            if (!$make) {
                return null;
            }
            try {
                $node = $in->newFolder($name);
            } catch (Throwable) {
                $node = $in->get($name); // another request made it just now
            }
        }
        return $node instanceof Folder ? $node : throw new RuntimeException('These edits could not be read.');
    }

    private function write(Folder|ISimpleFolder $folder, string $name, string $content): void {
        if ($folder instanceof Folder) {
            $folder->nodeExists($name) ? $folder->get($name)->putContent($content) : $folder->newFile($name, $content);
        } else {
            $folder->fileExists($name) ? $folder->getFile($name)->putContent($content) : $folder->newFile($name, $content);
        }
    }

    private function put(int $fileId, string $name, string $content): void {
        $this->write($this->folder($this->follow($fileId, $this->row($fileId)), $fileId, true), $name, $content);
    }

    private function file(int $fileId, string $name, ?array $row): File|ISimpleFile|null {
        foreach ($this->places($fileId, $row) as $owner) {
            try {
                $folder = $this->folder($owner, $fileId);
                $file = $folder instanceof Folder ? $folder->get($name) : $folder?->getFile($name);
                if ($file instanceof File || $file instanceof ISimpleFile) {
                    return $file;
                }
            } catch (NotFoundException|NoUserException) {
                // Not here: look in the next place.
            }
        }
        return null;
    }

    private function read(int $fileId, string $name, ?array $row = null): ?string {
        try {
            return $this->file($fileId, $name, $row ?? $this->row($fileId))?->getContent();
        } catch (NotFoundException) {
            return null;
        }
    }

    /** An old recipe that stays behind does no harm, so this never stops a save. */
    private function drop(int $fileId, string $name, ?array $row): void {
        try {
            $this->file($fileId, $name, $row)?->delete();
        } catch (Throwable) {
        }
    }
}
