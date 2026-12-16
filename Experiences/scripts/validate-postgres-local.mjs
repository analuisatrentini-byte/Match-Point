// Runs the PostgreSQL integration test against an isolated PGlite instance.
// Optional test-only dependencies live outside this repository.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const modules=process.env.MATCH_POINT_PGLITE_MODULES;
if(!modules || !path.isAbsolute(modules)) throw new Error('Set MATCH_POINT_PGLITE_MODULES to an absolute test-only node_modules directory. See README.md.');
const load=createRequire(path.join(modules,'_matchpoint_test.cjs'));
const {PGlite}=load('@electric-sql/pglite');
const {PGLiteSocketServer}=load('@electric-sql/pglite-socket');
load.resolve('pg');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const db=await PGlite.create();
let socket;
try {
  await db.exec(await readFile(path.join(root,'schema.sql'),'utf8'));
  socket=new PGLiteSocketServer({db,port:0,host:'127.0.0.1',maxConnections:8});
  await socket.start();
  const address=socket.getServerConn();
  const databaseURL=`postgresql://postgres:postgres@${address}/postgres?sslmode=disable`;
  const result=await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['--test',path.join(root,'test/postgres.integration.test.mjs')],{cwd:root,stdio:'inherit',env:{...process.env,NODE_PATH:[modules,process.env.NODE_PATH].filter(Boolean).join(path.delimiter),MATCH_POINT_TEST_DATABASE_URL:databaseURL}});
    child.on('error',reject);child.on('close',(code,signal)=>resolve({code,signal}));
  });
  if(result.code!==0) { console.error(`PostgreSQL integration failed (${result.signal||result.code})`);process.exitCode=1; }
} finally {
  if(socket) await socket.stop();
  await db.close();
}
