#!/usr/bin/env -S bun
import type { Contract as End } from '../../snapshots/116ef0be259e53b4e0db7958c7eca227434b07afaa865877f45c072c9edba855/contract';
import endContract from '../../snapshots/116ef0be259e53b4e0db7958c7eca227434b07afaa865877f45c072c9edba855/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/6c8637c4a79aac05b7f0afc2952d16bc072526f518481461b9a7cd99fc7f8657/contract';
import startContract from '../../snapshots/6c8637c4a79aac05b7f0afc2952d16bc072526f518481461b9a7cd99fc7f8657/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'connections',
        column: col('fdw_host', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'connections',
        column: col('fdw_port', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
