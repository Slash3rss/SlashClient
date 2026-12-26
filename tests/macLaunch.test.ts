import assert from 'node:assert/strict';
import { it } from 'node:test';

it('on a Mac only versions that ask for it start on the first thread (LWJGL 2 hangs with it)', async () => {
  // read when the modules load, so they are loaded after this
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  const { versionArgs } = await import('../src/main/launch.js');
  const args = (v: object) => versionArgs(v as Parameters<typeof versionArgs>[0], {} as Parameters<typeof versionArgs>[1]);
  assert.deepEqual(args({ minecraftArguments: '--username ${auth_player_name}' }), {
    jvmArgs: ['-Djava.library.path=${natives_directory}', '-cp', '${classpath}'],
    gameArgs: ['--username', '${auth_player_name}', '--width', '${resolution_width}', '--height', '${resolution_height}'],
  });
  // 1.13+ says so in its own JSON
  const jvm = [{ rules: [{ action: 'allow', os: { name: 'osx' } }], value: ['-XstartOnFirstThread'] }, '-cp', '${classpath}'];
  assert.deepEqual(args({ arguments: { jvm, game: [] } }).jvmArgs, ['-XstartOnFirstThread', '-cp', '${classpath}']);
});
