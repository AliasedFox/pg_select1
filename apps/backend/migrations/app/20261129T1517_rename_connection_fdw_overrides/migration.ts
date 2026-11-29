#!/usr/bin/env -S bun
import type { Contract as End } from '../../snapshots/60c40b3dbea5f43700d18cc987ee766bbf4108384f76d5f711b577cb2053ef0d/contract';
import endContract from '../../snapshots/60c40b3dbea5f43700d18cc987ee766bbf4108384f76d5f711b577cb2053ef0d/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/986ce4d1c37dcd84d627774af75e5368d8ae3c2b71fab61d23af4af53f8057af/contract';
import startContract from '../../snapshots/986ce4d1c37dcd84d627774af75e5368d8ae3c2b71fab61d23af4af53f8057af/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      ...this.renameColumn({
        schema: 'public',
        table: 'connections',
        column: 'fdw_host',
        to: 'fdw_host_override',
      }),
      ...this.renameColumn({
        schema: 'public',
        table: 'connections',
        column: 'fdw_port',
        to: 'fdw_port_override',
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
