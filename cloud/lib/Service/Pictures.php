<?php

declare(strict_types=1);

namespace OCA\PlainShowPhoto\Service;

use OCA\PlainShow\Service\Albums;
use OCA\PlainShow\Service\PhotoSettings;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use RuntimeException;

/** Photos for the editor: what they are, and saving finished pictures as files. */
class Pictures {
    private const MAX_FILE = 300 * 1024 * 1024;

    public function __construct(private Edits $edits, private Albums $albums, private IRootFolder $root, private PhotoSettings $settings) {
    }

    /**
     * @param list<int> $ids in the order wanted; an album brings its own photos
     * @return list<array>
     */
    public function describe(string $account, array $ids, int $album): array {
        $own = [];
        if ($album > 0) {
            foreach ($this->albums->photos($account, $album) as $photo) {
                $own[$photo['id']] = $photo['mine'];
            }
            $ids = array_keys($own);
        }
        $out = [];
        foreach (array_slice(array_values(array_unique($ids)), 0, 2000) as $id) {
            try {
                $file = ($own[$id] ?? true) ? $this->edits->readable($account, $id) : $this->edits->readable($account, $id, $album);
            } catch (RuntimeException) {
                continue;
            }
            if (!str_starts_with($file->getMimetype(), 'image/') || $file->getMimetype() === 'image/svg+xml') {
                continue;
            }
            $out[] = ['id' => (string)$id, 'name' => $file->getName(), 'mime' => $file->getMimetype(), 'version' => $file->getEtag(), 'writable' => ($own[$id] ?? true) && $file->isUpdateable()];
        }
        return $out;
    }

    /** One folder for the file panel: folders first, then photos, by name. 0 is the person's own top folder. */
    public function folder(string $account, int $id): array {
        $home = $this->root->getUserFolder($account);
        $folder = $id === 0 ? $home : $home->getFirstNodeById($id);
        if (!$folder instanceof Folder || !$folder->isReadable()) {
            throw new RuntimeException('That folder is not there any more.');
        }
        $folders = $photos = [];
        foreach ($folder->getDirectoryListing() as $node) {
            if (str_starts_with($node->getName(), '.')) {
                continue;
            }
            if ($node instanceof Folder) {
                $folders[] = ['id' => $node->getId(), 'name' => $node->getName()];
            } elseif (str_starts_with($node->getMimetype(), 'image/') && !in_array($node->getMimetype(), ['image/svg+xml', 'image/gif'], true) && $node->isUpdateable()) {
                $photos[] = ['id' => $node->getId(), 'name' => $node->getName()];
            }
        }
        $byName = static fn (array $a, array $b): int => strnatcasecmp($a['name'], $b['name']);
        usort($folders, $byName);
        usort($photos, $byName);
        return ['folders' => $folders, 'photos' => array_slice($photos, 0, 2000)];
    }

    /** Writes over a photo. Cloud keeps the old one as an earlier version of the file. */
    public function replace(File $file, int $length): void {
        $picture = $this->receive($length);
        $kind = $this->kind($picture);
        if ($kind !== $file->getMimetype()) {
            throw new RuntimeException('Only a picture of the same type can replace this photo.');
        }
        rewind($picture);
        $file->putContent($picture);
        $this->edits->clear($file->getId());
    }

    /** A picture from somebody's computer, into their photo folder. */
    public function upload(string $account, string $name, int $length): File {
        $home = $this->root->getUserFolder($account);
        $wanted = trim($this->settings->folder($account), '/') ?: 'Photos';
        $folder = $home->nodeExists($wanted) ? $home->get($wanted) : $home->newFolder($wanted);
        if (!$folder instanceof Folder) {
            throw new RuntimeException('The picture cannot be saved here.');
        }
        return $this->store($folder, $name, $length);
    }

    /** Saves beside the photo, never over another file. */
    public function copy(File $photo, string $name, int $length): File {
        $folder = $photo->getParent();
        if (!$folder instanceof Folder) {
            throw new RuntimeException('The picture cannot be saved here.');
        }
        return $this->store($folder, $name, $length);
    }

    private function store(Folder $folder, string $name, int $length): File {
        $name = trim(basename(str_replace('\\', '/', $name)));
        if ($name === '' || !$folder->isCreatable()) {
            throw new RuntimeException('The picture cannot be saved here.');
        }
        $picture = $this->receive($length);
        $types = ['image/jpeg' => ['jpg', 'jpeg'], 'image/png' => ['png'], 'image/webp' => ['webp']][$this->kind($picture)] ?? null;
        if ($types === null || !in_array(strtolower(pathinfo($name, PATHINFO_EXTENSION)), $types, true)) {
            throw new RuntimeException('The picture could not be read.');
        }
        rewind($picture);
        return $folder->newFile($folder->getNonExistingName($name), $picture);
    }

    /** @return resource the whole upload, or an error: a lost connection must not leave half a photo */
    private function receive(int $length) {
        if ($length <= 0 || $length > self::MAX_FILE) {
            throw new RuntimeException('The file is empty or too large.');
        }
        $in = fopen('php://input', 'rb');
        $copy = fopen('php://temp/maxmemory:' . (8 * 1024 * 1024), 'w+b');
        if ($in === false || $copy === false || stream_copy_to_stream($in, $copy) !== $length) {
            throw new RuntimeException('The upload was cut off. Try again.');
        }
        return $copy;
    }

    /** @param resource $picture */
    private function kind($picture): string {
        rewind($picture);
        $head = (string)fread($picture, 12);
        return match (true) {
            str_starts_with($head, "\xff\xd8\xff") => 'image/jpeg',
            str_starts_with($head, "\x89PNG\r\n") => 'image/png',
            str_starts_with($head, 'RIFF') && substr($head, 8, 4) === 'WEBP' => 'image/webp',
            default => '',
        };
    }
}
