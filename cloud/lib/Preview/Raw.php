<?php

declare(strict_types=1);

namespace OCA\PlainShowPhoto\Preview;

use OCA\PlainShowPhoto\Service\RawFile;
use OCP\Files\File;
use OCP\Files\FileInfo;
use OCP\IImage;
use OCP\Image;
use OCP\Preview\IProviderV2;

/** Shows RAW photos with the picture the camera stored in them. */
class Raw implements IProviderV2 {
    public function getMimeType(): string {
        return '/image\/x-dcraw/';
    }

    public function isAvailable(FileInfo $file): bool {
        return $file->getSize() > 0;
    }

    public function getThumbnail(File $file, int $maxX, int $maxY): ?IImage {
        $in = $file->fopen('rb');
        if (!is_resource($in)) {
            return null;
        }
        $found = RawFile::preview($in, max($maxX, $maxY));
        fclose($in);
        if ($found === null) {
            return null;
        }
        $image = new Image();
        if (!$image->loadFromData($found['jpeg']) || !$image->valid()) {
            return null;
        }
        $image->scaleDownToFit($maxX, $maxY);
        // The JPEG inside rarely says which way up it is; the RAW file does.
        $picture = $image->resource();
        $turn = [3 => 180, 4 => 180, 5 => 270, 6 => 270, 7 => 90, 8 => 90][$found['orientation']] ?? 0;
        if ($picture instanceof \GdImage && $turn !== 0) {
            $turned = imagerotate($picture, $turn, 0);
            if ($turned !== false) {
                $image->setResource($turned);
            }
        }
        return $image;
    }
}
