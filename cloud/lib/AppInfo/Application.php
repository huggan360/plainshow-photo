<?php

declare(strict_types=1);

namespace OCA\PlainShowPhoto\AppInfo;

use OCA\PlainShowPhoto\Listener\Removed;
use OCA\PlainShowPhoto\Preview\Raw;
use OCP\AppFramework\App;
use OCP\AppFramework\Bootstrap\IBootContext;
use OCP\AppFramework\Bootstrap\IBootstrap;
use OCP\AppFramework\Bootstrap\IRegistrationContext;
use OCP\Files\Cache\CacheEntryRemovedEvent;

class Application extends App implements IBootstrap {
    public const APP_ID = 'plainshow_photo';

    public function __construct() {
        parent::__construct(self::APP_ID);
    }

    public function register(IRegistrationContext $context): void {
        $context->registerEventListener(CacheEntryRemovedEvent::class, Removed::class);
        $context->registerPreviewProvider(Raw::class, '/^image\/x-dcraw$/');
    }

    public function boot(IBootContext $context): void {
    }
}
