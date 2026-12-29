<?php

declare(strict_types=1);

namespace OCA\PlainShowPhoto\Listener;

use OCA\PlainShowPhoto\Service\Edits;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\Files\Cache\CacheEntryRemovedEvent;

/**
 * A photo that is gone for good takes its edits along. Moving to the trash
 * keeps the file's id, so a restored photo still has them.
 *
 * @template-implements IEventListener<CacheEntryRemovedEvent>
 */
class Removed implements IEventListener {
    public function __construct(private Edits $edits) {
    }

    public function handle(Event $event): void {
        if ($event instanceof CacheEntryRemovedEvent) {
            $this->edits->forget($event->getFileId());
        }
    }
}
