#!/usr/bin/env node
// Checked before anything else is loaded: the built-in SQLite module this server uses does not exist on older Node.
const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  process.stderr.write(`karjoo-mcp needs Node.js 22.13 or newer (found ${process.versions.node}). Install a current Node.js from https://nodejs.org and try again.\n`);
  process.exit(1);
}
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w.name !== 'ExperimentalWarning') process.stderr.write(`${w.name}: ${w.message}\n`);
});
try {
  const { main } = await import('./main.ts');
  await main(process.argv.slice(2));
} catch (err) {
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(1);
}
