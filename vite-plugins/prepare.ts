import { writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { buildSync } from 'esbuild';

import { stageProfile } from './profile.ts';

const output = 'src/generated/profile';
const { themes, defaults, title, logo, favicon } = stageProfile(process.env.DEPLOYMENT_PROFILE, output);
writeFileSync(join(output, 'registry.json'), JSON.stringify({ themes, defaults }));
writeFileSync(join(output, 'brand.json'), JSON.stringify({ title, logo }));

// A classic blocking script can run before React, without inline script or eval.
const { metafile } = buildSync({
  entryPoints: ['src/deployment/init.ts'],
  entryNames: 'assets/theme-init-[hash]',
  outdir: join(output, 'public'),
  bundle: true,
  minify: true,
  metafile: true,
});
const script = '/assets/' + basename(Object.keys(metafile.outputs)[0]);
writeFileSync(join(output, 'head.json'), JSON.stringify({ title, favicon, script }));
