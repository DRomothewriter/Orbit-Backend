import fs from 'fs';
import path from 'path';

jest.unmock('fs');

const parseSemver = (version: string): [number, number, number] => {
	const cleaned = version.replace(/^[^0-9]*/, '');
	const [major = 0, minor = 0, patch = 0] = cleaned.split('.').map((n) => Number.parseInt(n, 10) || 0);
	return [major, minor, patch];
};

const isAtLeast = (version: string, minVersion: string): boolean => {
	const [aMaj, aMin, aPat] = parseSemver(version);
	const [bMaj, bMin, bPat] = parseSemver(minVersion);
	if (aMaj !== bMaj) return aMaj > bMaj;
	if (aMin !== bMin) return aMin > bMin;
	return aPat >= bPat;
};

const findMinimatchPackageJsons = (dir: string, results: string[] = []): string[] => {
	if (!fs.existsSync(dir)) return results;
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name === 'minimatch') {
				const pkgPath = path.join(fullPath, 'package.json');
				if (fs.existsSync(pkgPath)) {
					results.push(pkgPath);
				}
			} else if (entry.name === 'node_modules' || entry.name.startsWith('@')) {
				findMinimatchPackageJsons(fullPath, results);
			} else {
				const nestedNm = path.join(fullPath, 'node_modules');
				if (fs.existsSync(nestedNm)) {
					findMinimatchPackageJsons(nestedNm, results);
				}
			}
		}
	}
	return results;
};

describe('Dependency Security — minimatch >= 11.0.1 (Mitigation 4)', () => {
	const projectRoot = path.resolve(__dirname, '..');

	it('declares an npm override for minimatch >= 11.0.1 in package.json', () => {
		const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf-8'));
		expect(pkg.overrides).toBeDefined();
		expect(pkg.overrides.minimatch).toBeDefined();
		expect(isAtLeast(pkg.overrides.minimatch, '11.0.1')).toBe(true);
	});

	it('resolves every installed copy of minimatch in node_modules to >= 11.0.1', () => {
		const minimatchFiles = findMinimatchPackageJsons(path.join(projectRoot, 'node_modules'));
		expect(minimatchFiles.length).toBeGreaterThan(0);

		for (const pkgFile of minimatchFiles) {
			const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf-8'));
			expect(isAtLeast(pkg.version, '11.0.1')).toBe(true);
		}
	});
});
