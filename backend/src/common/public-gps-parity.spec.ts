import * as fs from 'fs';
import * as path from 'path';
import { PUBLIC_GPS_CELL_DEGREES } from './pii-consent.policy';

/**
 * enhancement/approximate-public-gps T-4 (NFR-5, design §5.2 JD-2) — the cell
 * size lives once per package: the backend policy and the frontend spread
 * module. This test reads the REAL frontend source and fails if they differ,
 * so changing one without the other turns it red.
 *
 * Precedent for reading across packages: `generate-template.spec.ts`.
 */
const FRONTEND_MODULE = path.resolve(
  __dirname,
  '../../../frontend/lib/geo/public-gps.ts',
);

describe('public GPS cell size parity (backend policy vs frontend mirror)', () => {
  it('frontend PUBLIC_GPS_CELL_DEGREES equals the backend constant', () => {
    const source = fs.readFileSync(FRONTEND_MODULE, 'utf8');
    const match = source.match(
      /export\s+const\s+PUBLIC_GPS_CELL_DEGREES\s*(?::\s*number)?\s*=\s*([0-9]*\.?[0-9]+)\s*;/,
    );
    // No match must FAIL, never skip.
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBe(PUBLIC_GPS_CELL_DEGREES);
  });
});
