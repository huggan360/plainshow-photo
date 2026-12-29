<?php

declare(strict_types=1);

namespace OCA\PlainShowPhoto\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Files\IMimeTypeLoader;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

class Version000100Date20261229000000 extends SimpleMigrationStep {
    public function __construct(private IMimeTypeLoader $types) {
    }

    /** Canon's newer RAW files were stored as unknown files until now. */
    public function postSchemaChange(IOutput $output, Closure $schemaClosure, array $options): void {
        $this->types->updateFilecache('cr3', $this->types->getId('image/x-dcraw'));
    }

    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        /** @var ISchemaWrapper $schema */
        $schema = $schemaClosure();
        if (!$schema->hasTable('plainshow_photo_edits')) {
            $table = $schema->createTable('plainshow_photo_edits');
            $table->addColumn('file_id', Types::BIGINT, ['notnull' => true]);
            $table->addColumn('revision', Types::BIGINT, ['notnull' => true]);
            $table->addColumn('recipe', Types::TEXT, ['notnull' => true, 'length' => 16777215]);
            $table->addColumn('changed', Types::BIGINT, ['notnull' => true]);
            // The revision the stored preview shows, 0 without one.
            $table->addColumn('preview', Types::BIGINT, ['notnull' => true, 'default' => 0]);
            $table->setPrimaryKey(['file_id']);
        }
        return $schema;
    }
}
