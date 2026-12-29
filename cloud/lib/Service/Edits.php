<?php

declare(strict_types=1);

namespace OCA\PlainShowPhoto\Service;

use OCA\PlainShow\Service\Albums;
use OCP\DB\Exception as DbException;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Files\File;
use OCP\Files\IAppData;
use OCP\Files\IRootFolder;
use OCP\Files\NotFoundException;
use OCP\Files\SimpleFS\ISimpleFolder;
use OCP\IDBConnection;
use RuntimeException;
use Throwable;

/**
 * Photo edits: a recipe (JSON) per file with a revision that goes up on every
 * save, the AI masks it uses and a finished preview, all made by the person's
 * own device. The original file is not touched.
 */
class Edits {
    public const MAX_RECIPE = 4 * 1024 * 1024;
    private const TABLE = 'plainshow_photo_edits';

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
        $q = $this->db->getQueryBuilder();
        $row = $q->select('revision', 'recipe', 'preview')->from(self::TABLE)
            ->where($q->expr()->eq('file_id', $q->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)))
            ->executeQuery()->fetchAssociative();
        // Objects stay objects: an empty {} must not come back as [].
        return $row === false ? ['revision' => 0, 'recipe' => null, 'preview' => 0]
            : ['revision' => (int)$row['revision'], 'recipe' => json_decode((string)$row['recipe']), 'preview' => (int)$row['preview']];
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
        if ($base === 0) {
            $q = $this->db->getQueryBuilder();
            try {
                $q->insert(self::TABLE)->values([
                    'file_id' => $q->createNamedParameter($fileId, IQueryBuilder::PARAM_INT),
                    'revision' => $q->createNamedParameter(1, IQueryBuilder::PARAM_INT),
                    'recipe' => $q->createNamedParameter($recipe),
                    'changed' => $q->createNamedParameter(time(), IQueryBuilder::PARAM_INT),
                    'preview' => $q->createNamedParameter(0, IQueryBuilder::PARAM_INT),
                ])->executeStatement();
                return 1;
            } catch (DbException $error) {
                if ($error->getReason() === DbException::REASON_UNIQUE_CONSTRAINT_VIOLATION) {
                    return null;
                }
                throw $error;
            }
        }
        $q = $this->db->getQueryBuilder();
        $written = $q->update(self::TABLE)
            ->set('revision', $q->createNamedParameter($base + 1, IQueryBuilder::PARAM_INT))
            ->set('recipe', $q->createNamedParameter($recipe))
            ->set('changed', $q->createNamedParameter(time(), IQueryBuilder::PARAM_INT))
            ->where($q->expr()->eq('file_id', $q->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)))
            ->andWhere($q->expr()->eq('revision', $q->createNamedParameter($base, IQueryBuilder::PARAM_INT)))
            ->executeStatement();
        return $written === 1 ? $base + 1 : null;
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
            $now = $this->get($fileId)['revision'];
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
        if ($this->get($fileId)['revision'] !== $revision) {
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
        return $this->get($fileId)['preview'] > 0 ? $this->read($fileId, $small ? 'small.jpg' : 'preview.jpg') : null;
    }

    public function saveMask(int $fileId, string $part, string $png): void {
        if (!preg_match('/^[0-9a-z-]{1,40}$/D', $part) || !str_starts_with($png, "\x89PNG") || strlen($png) > 4 * 1024 * 1024) {
            throw new RuntimeException('The mask could not be read.');
        }
        $this->put($fileId, "$part.png", $png);
    }

    public function mask(int $fileId, string $part): ?string {
        return preg_match('/^[0-9a-z-]{1,40}$/D', $part) ? $this->read($fileId, "$part.png") : null;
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
        $q = $this->db->getQueryBuilder();
        $had = $q->delete(self::TABLE)->where($q->expr()->eq('file_id', $q->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)))->executeStatement();
        if ($had > 0) {
            try {
                $this->data->getFolder((string)$fileId)->delete();
            } catch (Throwable) {
                // It had no masks or preview.
            }
        }
    }

    private function folder(int $fileId): ISimpleFolder {
        try {
            return $this->data->getFolder((string)$fileId);
        } catch (NotFoundException) {
            return $this->data->newFolder((string)$fileId);
        }
    }

    private function put(int $fileId, string $name, string $content): void {
        $folder = $this->folder($fileId);
        $folder->fileExists($name) ? $folder->getFile($name)->putContent($content) : $folder->newFile($name, $content);
    }

    private function read(int $fileId, string $name): ?string {
        try {
            return $this->data->getFolder((string)$fileId)->getFile($name)->getContent();
        } catch (NotFoundException) {
            return null;
        }
    }
}
