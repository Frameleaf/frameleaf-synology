// Real SPK assembly/lifecycle with synthetic signed-manifest and SDK fixtures.
// This check does not claim that the Synology vendor SDK or a physical NAS ran.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { buildSpk } = require('../packaging/build-spk.cjs');
const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'native-spk-check-')));
const evidenceRoot = path.join(directory, 'builds'); fs.mkdirSync(evidenceRoot);
const digest = `sha256:${'b'.repeat(64)}`, sourceCommit = 'a'.repeat(40);
const manifest = { schemaVersion: 1, component: 'frameleaf-manager', repository: 'Frameleaf/frameleaf-app',
  tag: 'manager-v0.1.0', sourceCommit, image: `ghcr.io/frameleaf/frameleaf-manager@${digest}`,
  buildRun: 'https://github.com/Frameleaf/frameleaf-app/actions/runs/123',
  architectures: ['amd64', 'arm64'].map(architecture => ({ architecture, sourceCommit,
    repository: 'Frameleaf/frameleaf-app', runId: '123', runAttempt: '1', digest,
    configDigest: digest, archiveSha256: 'c'.repeat(64), rootfsDiffIds: [digest], smoke: 'passed' })) };
const request = async () => ({ head_sha: sourceCommit, head_branch: 'main',
  head_repository: { full_name: manifest.repository }, event: 'workflow_dispatch', status: 'completed',
  conclusion: 'success', path: '.github/workflows/manager.yml', run_attempt: 1 });
const run = (program, args) => {
  assert.equal(program, 'cosign');
  if (args[0] === 'verify') return '[]';
  return JSON.stringify({ payload: Buffer.from(JSON.stringify({
    predicateType: 'https://frameleaf.net/attestations/manager-release/v1',
    subject: [{ name: 'ghcr.io/frameleaf/frameleaf-manager', digest: { sha256: digest.slice(7) } }], predicate: manifest,
  })).toString('base64') });
};

(async()=>{
 const file=path.join(directory,'manifest.json'),sdk=path.join(directory,'sdk');fs.writeFileSync(file,JSON.stringify(manifest));fs.mkdirSync(sdk);
 fs.writeFileSync(path.join(sdk,'config'),JSON.stringify({...JSON.parse(fs.readFileSync(path.join(__dirname,'../dsm/app.config'),'utf8')),JSfiles:['FrameleafManager.js']}));
 for(const name of ['FrameleafManager.js','style.css'])fs.copyFileSync(path.join(__dirname,name.endsWith('.js')?'../dsm/src/'+name:'../dsm/'+name),path.join(sdk,name));
 const one=await buildSpk(file,sdk,path.join(evidenceRoot,'one'),'0.1.0-1',{run,request});
 await new Promise(resolve=>setTimeout(resolve,1200));
 const previousUmask=process.umask(0o077);
 const two=await buildSpk(file,sdk,path.join(evidenceRoot,'two'),'0.1.0-1',{run,request});
 process.umask(previousUmask);
 const hash=file=>require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
 assert.equal(hash(one),hash(two),'Same admitted source/tools must produce identical SPK bytes');
 const unpack=path.join(directory,'unpack');fs.mkdirSync(unpack);execFileSync('tar',['-xf',two,'-C',unpack]);
 const payload=path.join(directory,'payload');fs.mkdirSync(payload);execFileSync('tar',['-xzf',path.join(unpack,'package.tgz'),'-C',payload]);
 for(const file of ['scripts/preinst','scripts/start-stop-status'])assert.equal(fs.statSync(path.join(unpack,file)).mode & 0o777,0o755);
 assert.equal(fs.statSync(path.join(payload,'ui/setup.cgi')).mode & 0o777,0o755);
 assert.equal(fs.statSync(path.join(payload,'ui/FrameleafManager.js')).mode & 0o777,0o644);
 const info=fs.readFileSync(path.join(unpack,'INFO'),'utf8');
 for(const expected of ['displayname="Frameleaf Manager"','support_url="https://frameleaf.app/help/"','report_url="https://frameleaf.app/help/"','helpurl="https://frameleaf.app/docs/nas/synology/"','precheckstartstop="yes"'])assert(info.includes(expected),`INFO missing ${expected}`);
 assert.match(info,/^extractsize="[1-9][0-9]*"$/m);
 for(const size of [16,24,32,48,64,72,256])assert.equal(fs.statSync(path.join(payload,`ui/images/icon_${size}.png`)).mode & 0o777,0o644);
 for(const lang of ['enu','ger','fre','jpn','cht','chs','spn','nld']){
  assert.equal(fs.statSync(path.join(payload,`ui/texts/${lang}/strings`)).mode & 0o777,0o644);
  assert(!fs.existsSync(path.join(payload,`ui/texts/${lang}/mails`)),`ui/texts/${lang}/mails must not be bundled without sysnotify`);
 }
 assert.equal(fs.statSync(path.join(payload,'ui/helptoc')).mode & 0o777,0o644);
 const helptoc=JSON.parse(fs.readFileSync(path.join(payload,'ui/helptoc'),'utf8'));
 assert.equal(helptoc.app,'SYNO.SDS.App.FrameleafManager.Instance');
 assert.equal(helptoc.content,'help/enu/index.html');
 for(const page of ['index.html','storage.html','backups.html','network.html']){
  const rel=`help/enu/${page}`;
  assert.equal(fs.statSync(path.join(payload,'ui',rel)).mode & 0o777,0o644);
  assert(helptoc.toc.some(entry=>entry.content===rel),`helptoc missing ${rel}`);
 }
 const resource=JSON.parse(fs.readFileSync(path.join(unpack,'conf/resource'),'utf8'));
 assert.deepEqual(Object.keys(resource).sort(),['docker-project','port-config','web-config'],'conf/resource must only declare third-party-safe DSM workers');
 for(const forbidden of ['csp-rule','sysnotify','syslog-config'])assert(!Object.prototype.hasOwnProperty.call(resource,forbidden),`conf/resource must not contain Synology-exclusive worker ${forbidden}`);
 assert.equal(fs.statSync(path.join(payload,'project/FrameleafManager.sc')).mode & 0o777,0o644);
 for(const removed of ['project/syslog-ng.conf','project/logrotate.conf'])assert(!fs.existsSync(path.join(payload,removed)),`${removed} must not be bundled without syslog-config`);
 const resolvePayloadPath=(relpath,expectDir=false)=>{
  assert.equal(typeof relpath,'string');
  assert(!path.isAbsolute(relpath),`Resource path must be relative: ${relpath}`);
  const target=path.resolve(payload,relpath);
  const realTarget=fs.realpathSync(target);
  assert(realTarget.startsWith(payload+path.sep),`Resource path escapes payload: ${relpath}`);
  const stat=fs.lstatSync(realTarget);
  assert(expectDir?stat.isDirectory():stat.isFile(),`Unexpected resource path type: ${relpath}`);
  return realTarget;
 };
 resolvePayloadPath(resource['port-config']['protocol-file']);
 assert(fs.readFileSync(path.join(unpack,'LICENSE')).equals(fs.readFileSync(path.join(__dirname,'../LICENSE'))));
 console.log('PASS: SPK bytes reproduce from synthetic authenticated-manifest and SDK fixtures.');
})().catch(error=>{console.error(error.message);process.exitCode=1}).finally(()=>fs.rmSync(directory,{recursive:true,force:true}));
