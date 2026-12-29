<?php

declare(strict_types=1);

namespace OCA\PlainShowPhoto\Service;

/**
 * Finds the finished JPEGs a camera stores inside a RAW file, by reading its
 * directory only. Nothing is developed here: that would be far too heavy for
 * a small server.
 */
final class RawFile {
    private const MAX_JPEG = 40 * 1024 * 1024;
    /** @var list<array{0: int, 1: int}> */
    private array $found = [];
    private int $orientation = 1;
    private bool $little = true;

    /** @param resource $in a seekable file */
    private function __construct(private $in) {
    }

    /**
     * The smallest stored picture that is at least $size on its long side, else the largest.
     *
     * @param resource $in
     * @return array{jpeg: string, orientation: int}|null
     */
    public static function preview($in, int $size): ?array {
        $raw = new self($in);
        $raw->scan();
        $best = null;
        foreach ($raw->found as [$offset, $length]) {
            $long = $raw->longSide($offset, $length);
            if ($long > 0 && ($best === null || ($best[2] < $size ? $long > $best[2] : $long >= $size && $long < $best[2]))) {
                $best = [$offset, $length, $long];
            }
        }
        $jpeg = $best === null ? '' : $raw->at($best[0], $best[1]);
        return $jpeg === '' ? null : ['jpeg' => $jpeg, 'orientation' => $raw->orientation];
    }

    private function at(int $offset, int $length): string {
        if ($offset < 0 || $length <= 0 || $length > self::MAX_JPEG || fseek($this->in, $offset) !== 0) {
            return '';
        }
        return (string)stream_get_contents($this->in, $length);
    }

    private function scan(): void {
        $head = $this->at(0, 160);
        if (str_starts_with($head, 'FUJIFILMCCD-RAW') && strlen($head) >= 92) {
            ['o' => $offset, 'l' => $length] = unpack('No/Nl', $head, 84);
            $this->found[] = [$offset, $length];
            return;
        }
        if (substr($head, 4, 8) === 'ftypcrx ') {
            $this->canon3();
            return;
        }
        if (strlen($head) >= 8 && (str_starts_with($head, 'II') || str_starts_with($head, 'MM'))) {
            $this->little = $head[0] === 'I';
            $seen = [];
            $this->directory($this->number($head, 4, 4), $seen, true);
        }
    }

    private function number(string $data, int $at, int $bytes): int {
        $part = substr($data, $at, $bytes);
        return strlen($part) < $bytes ? 0 : (int)unpack($bytes === 2 ? ($this->little ? 'v' : 'n') : ($this->little ? 'V' : 'N'), $part)[1];
    }

    /**
     * The entries of a directory as tag => [count, value, place of the value], and where the next one is.
     *
     * @return array{0: array<int, array{0: int, 1: int, 2: int}>, 1: int}
     */
    private function tags(int $offset): array {
        $count = $this->number($this->at($offset, 2), 0, 2);
        if ($count < 1 || $count > 1000) {
            return [[], 0];
        }
        $data = $this->at($offset + 2, $count * 12 + 4);
        $tags = [];
        for ($i = 0; $i < $count; $i++) {
            $type = $this->number($data, $i * 12 + 2, 2);
            $n = $this->number($data, $i * 12 + 4, 4);
            $value = $this->number($data, $i * 12 + 8, $type === 3 && $n === 1 ? 2 : 4);
            $tags[$this->number($data, $i * 12, 2)] = [$n, $value, $offset + 2 + $i * 12 + 8];
        }
        return [$tags, $this->number($data, $count * 12, 4)];
    }

    /** Olympus and OM System keep the picture in their own notes, with places counted from the start of those. */
    private function olympus(int $exif): void {
        $notes = $this->tags($exif)[0][0x927c][1] ?? 0;
        $head = $notes > 0 ? $this->at($notes, 16) : '';
        $skip = str_starts_with($head, "OLYMPUS\0") ? 12 : (str_starts_with($head, "OM SYSTEM\0") ? 16 : 0);
        $settings = $skip > 0 ? $this->tags($notes + $skip)[0][0x2020][1] ?? 0 : 0;
        $tags = $settings > 0 ? $this->tags($notes + $settings)[0] : [];
        if (isset($tags[0x101], $tags[0x102])) {
            $this->found[] = [$notes + $tags[0x101][1], $tags[0x102][1]];
        }
    }

    /** One TIFF directory, those inside it, and the next. */
    private function directory(int $offset, array &$seen, bool $first = false): void {
        while ($offset > 0 && !isset($seen[$offset]) && count($seen) < 40) {
            $seen[$offset] = true;
            [$tags, $next] = $this->tags($offset);
            if ($first && isset($tags[0x8769])) {
                $this->olympus($tags[0x8769][1]);
            }
            if ($first && isset($tags[0x112]) && $tags[0x112][1] >= 1 && $tags[0x112][1] <= 8) {
                $this->orientation = $tags[0x112][1];
            }
            if (isset($tags[0x201], $tags[0x202])) {
                $this->found[] = [$tags[0x201][1], $tags[0x202][1]];
            }
            if (isset($tags[0x111], $tags[0x117]) && $tags[0x111][0] === 1) {
                $this->found[] = [$tags[0x111][1], $tags[0x117][1]];
            }
            if (isset($tags[0x2e])) { // Panasonic
                $this->found[] = [$tags[0x2e][1], $tags[0x2e][0]];
            }
            if (isset($tags[0x14a])) {
                [$n, $value, $place] = $tags[0x14a];
                $list = $this->at($n === 1 ? $place : $value, min($n, 16) * 4);
                for ($i = 0; $i < min($n, 16); $i++) {
                    $this->directory($this->number($list, $i * 4, 4), $seen);
                }
            }
            $offset = $next;
            $first = false;
        }
    }

    /** Canon CR3: boxes as in MP4, with the preview in one of them and the full picture as the first track. */
    private function canon3(): void {
        $offset = 0;
        for ($i = 0; $i < 20; $i++) {
            $head = $this->at($offset, 32);
            if (strlen($head) < 16) {
                return;
            }
            $size = (int)unpack('N', $head)[1];
            $body = 8;
            if ($size === 1) {
                $size = (int)unpack('J', $head, 8)[1];
                $body = 16;
            }
            $type = substr($head, 4, 4);
            if ($type === 'uuid' && bin2hex(substr($head, 8, 16)) === 'eaf42b5e1c984b88b9fbb7dc406e4d16') {
                $box = $this->at($offset, 128);
                $at = strpos($box, 'PRVW');
                $start = strpos($box, "\xff\xd8");
                if ($at !== false && $start !== false && $start >= 4) {
                    $this->found[] = [$offset + $start, (int)unpack('N', $box, $start - 4)[1]];
                }
            }
            if ($type === 'moov' && $size < 1024 * 1024) {
                $moov = $this->at($offset, $size);
                // The first track is the full-size JPEG: its one size (stsz) and place (co64).
                $sizes = strpos($moov, 'stsz');
                $places = strpos($moov, 'co64');
                if ($sizes !== false && $places !== false && strlen($moov) > max($sizes + 20, $places + 20)) {
                    $same = (int)unpack('N', $moov, $sizes + 8)[1];
                    $this->found[] = [(int)unpack('J', $moov, $places + 12)[1], $same ?: (int)unpack('N', $moov, $sizes + 16)[1]];
                }
                $turn = strpos($moov, 'CMT1');
                if ($turn !== false) {
                    $exif = substr($moov, $turn + 4, 4096);
                    $this->little = str_starts_with($exif, 'II');
                    $start = $this->number($exif, 4, 4);
                    for ($k = 0; $k < min(100, $this->number($exif, $start, 2)); $k++) {
                        if ($this->number($exif, $start + 2 + $k * 12, 2) === 0x112) {
                            $this->orientation = max(1, min(8, $this->number($exif, $start + 10 + $k * 12, 2)));
                        }
                    }
                }
            }
            if ($size < $body) {
                return;
            }
            $offset += $size;
        }
    }

    /** 0 unless it is a JPEG browsers can show; RAW data itself is often a lossless JPEG. */
    private function longSide(int $offset, int $length): int {
        $data = $this->at($offset, min($length, 256 * 1024));
        if (!str_starts_with($data, "\xff\xd8")) {
            return 0;
        }
        for ($at = 2; $at + 9 < strlen($data) && $data[$at] === "\xff";) {
            $marker = ord($data[$at + 1]);
            if ($marker === 0xff) {
                $at++;
                continue;
            }
            if ($marker >= 0xc0 && $marker <= 0xcf && !in_array($marker, [0xc4, 0xc8, 0xcc], true)) {
                ['h' => $h, 'w' => $w] = unpack('nh/nw', $data, $at + 5);
                return $marker <= 0xc2 && ord($data[$at + 4]) === 8 ? max($h, $w) : 0;
            }
            $at += 2 + (int)unpack('n', $data, $at + 2)[1];
        }
        return 0;
    }
}
