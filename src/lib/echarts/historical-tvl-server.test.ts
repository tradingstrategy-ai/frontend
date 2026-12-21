import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DuckDBConnection } from '@duckdb/node-api';
import { getHistoricalWeeklyVaultRows } from './historical-tvl-server';

describe('getHistoricalWeeklyVaultRows', () => {
	test('returns each week as a plain date starting on Monday', async () => {
		const directory = await mkdtemp(join(tmpdir(), 'historical-tvl-'));
		const parquetFile = join(directory, 'prices.parquet');
		const connection = await DuckDBConnection.create();

		try {
			// 2026-03-18 is a Wednesday and 2026-03-22 the Sunday of the same week
			await connection.run(`
				CREATE TABLE prices (id VARCHAR, chain INTEGER, timestamp TIMESTAMP, total_assets DOUBLE);
				INSERT INTO prices VALUES
					('vault-a', 1, '2026-03-18 10:00:00', 100),
					('vault-a', 1, '2026-03-22 23:00:00', 300);
				COPY prices TO '${parquetFile.replaceAll("'", "''")}' (FORMAT PARQUET);
			`);
			const rows = await getHistoricalWeeklyVaultRows(parquetFile);

			// A timestamp here ('2026-03-16 00:00:00') is parsed as local time downstream
			expect(rows.map((row) => ({ ...row, week: String(row.week) }))).toEqual([
				{ id: 'vault-a', chainId: 1, week: '2026-03-16', tvl: 200 }
			]);
		} finally {
			connection.closeSync();
			await rm(directory, { recursive: true, force: true });
		}
	});
});
