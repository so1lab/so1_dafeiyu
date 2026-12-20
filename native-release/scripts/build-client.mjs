// dsh-pet 的 Web 半侧与宿主行绑定。复用同版本 MIT 客户端，只替换模块注册名。
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const from = process.env.SO1_BUILD_PET ? resolve(process.env.SO1_BUILD_PET)
  : dirname(fileURLToPath(import.meta.resolve('dsh-pet/package.json')));
const to = fileURLToPath(new URL('../native/dist/', import.meta.url));
const manifest = JSON.parse(readFileSync(join(from,'package.json'),'utf8'));
const js = readFileSync(join(from,'lib/client.js'));
const license = readFileSync(join(from,'LICENSE'),'utf8');
if (manifest.name !== 'dsh-pet' || manifest.version !== '0.4.14' ||
    createHash('sha256').update(js).digest('hex') !== '56d4892c654e7978f21166815fbcf98158e39aebe8e4ae4f2c26cd4e52d23d42' ||
    !license.includes('Copyright (c) 2026 PC2005-cloud')) throw Error('请从 npm 获取原版 dsh-pet@0.4.14 作为构建输入');
const tag = 'id: "dsh-pet",';
if (js.toString().split(tag).length !== 2) throw Error('客户端入口已变化');
mkdirSync(to,{recursive:true});
writeFileSync(join(to,'client.js'),'/*! dsh-pet 0.4.14, Copyright (c) 2026 PC2005-cloud, MIT. See dsh-pet.LICENSE */\n'+
  js.toString().replace(tag,'id: "dsh-pet-so1-interactions",'));
writeFileSync(join(to,'dsh-pet.LICENSE'), license);
