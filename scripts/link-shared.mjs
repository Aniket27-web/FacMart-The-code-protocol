import fs from 'node:fs';
import path from 'node:path';

const targetDir = path.resolve(import.meta.dirname, '../node_modules/@facmart/shared');

// If npm already created a working symlink/junction, leave it unless missing
if (!fs.existsSync(path.join(targetDir, 'src/index.ts'))) {
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(
    path.join(targetDir, 'package.json'),
    JSON.stringify(
      {
        name: '@facmart/shared',
        version: '0.1.0',
        type: 'module',
        main: './index.js',
        types: './index.d.ts',
        exports: { '.': { types: './index.d.ts', default: './index.js' } },
      },
      null,
      2
    )
  );
  fs.writeFileSync(
    path.join(targetDir, 'index.js'),
    "export * from '../../../packages/shared/src/index.ts';\n"
  );
  fs.writeFileSync(
    path.join(targetDir, 'index.d.ts'),
    "export * from '../../../packages/shared/src/index.ts';\n"
  );
}
