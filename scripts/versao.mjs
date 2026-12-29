// Gera dist/versao.json: a lista de arquivos que o programa instalado usa para se atualizar.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const dist = 'dist';
const arquivos = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && e.name !== 'versao.json')
  .map((e) => {
    const file = join(e.parentPath, e.name);
    return {
      caminho: relative(dist, file).replaceAll('\\', '/'),
      sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
    };
  })
  .sort((a, b) => (a.caminho < b.caminho ? -1 : 1));

writeFileSync(
  join(dist, 'versao.json'),
  JSON.stringify({ criado: Math.floor(Date.now() / 1000), arquivos }, null, 1)
);
console.log(`versao.json: ${arquivos.length} arquivos`);
