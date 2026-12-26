// Run with node artifacts/report.cjs after collecting the local QA evidence.
const { chromium } = require('../client/node_modules/@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = __dirname;
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const write = (f, data) => fs.writeFileSync(path.join(root, f), data);
const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const evidence = (title, file) => '<details><summary>'+title+'</summary><pre>'+escape(read(file))+'</pre></details>';
const image = (file, label) => '<img alt="'+label+'" src="data:image/png;base64,'+fs.readFileSync(path.join(root, file)).toString('base64')+'">';
const pair = (issue, fn) => '<div class="pair">'+['before','after'].map((stage,i) => {
  const file = issue+'/'+stage;
  return '<article><b>'+(i?'AFTER　修复后':'BEFORE　修复前')+'</b>'+fn(JSON.parse(read(file+'.json')), file)+
    evidence('查看脱敏记录',file+'.json')+'</article>';
}).join('')+'</div>';
const result = (label, value) => '<div class="line"><span>'+label+'</span><em>'+value+'</em></div>';
const report = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Avalon · 多人重连与身份验证</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:960px;background:#f4f5f8;color:#17223a;font:16px/1.65 system-ui,sans-serif}section,header{padding:26px 32px}header{background:#152543;color:white}h1,h2,h3,p{margin:0 0 10px}h1{font-size:32px}h2{font-size:25px}p{color:#45546c}small,b{font-size:13px;letter-spacing:1px;font-weight:700}small{color:#54698e}header small{color:#a9c8ff}.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin:14px 0}article{border-top:4px solid #a74532;border-radius:12px;background:white;padding:18px;min-width:0}article+article{border-color:#117259}b{color:#a74532}article+article b{color:#117259}h3{font-size:21px;margin:6px 0}img{display:block;width:100%;max-width:300px;margin:12px auto;border-radius:9px}.line{display:flex;justify-content:space-between;gap:10px;padding:9px 0;border-top:1px solid #e7ebf1;font-size:15px}em{font-weight:600;font-style:normal}summary{cursor:pointer;color:#335c97;font-size:14px;padding:6px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}section{border-bottom:1px solid #d2dbe6}.note{background:#e2ebf9;border-radius:10px;padding:12px 16px;color:#243c60;font-size:15px}
@media(max-width:680px){section,header{padding:18px}.pair{grid-template-columns:1fr}h1{font-size:24px}h2{font-size:21px}}
</style>
<header><small>AVALON　 /　 QA 02　 /　 本地验收</small><h1>五人对局 · 重连与身份验证</h1>服务端 44 / 44　　前端 25 / 25　　Playwright 7 / 7　　构建通过</header>
<section id="seat"><small>AV-002　 /　 P0</small><h2>第六个浏览器使用房主昵称加入</h2>
<p>五名玩家已经发牌。新浏览器输入相同的房间号和昵称，未持有房主的重连凭证。下图来自两次独立的本地测试，房间号随机。</p>
${pair('AV-002', (data,file) => '<h3>'+(data.duplicate==='error'?'停留在加入页':'进入身份牌页')+'</h3>'+result('原房主推进夜晚',data.originalHostAdvanced?'成功':'失败')+result('原标签页断线 / 刷新',data.reconnect && data.reload?'恢复成功':'失败')+image(file+'.png',file))}
<div class="note">修复后，无凭证、无效凭证及轮换前的旧凭证都被拒绝。旧版没有签发凭证。另一次投票测试让房主和已投票玩家同时掉线，重连后 5 人继续任务，原选票只计一次。</div></section>
<section id="admin"><small>AV-003　 /　 P0　 /　 SOCKET.IO</small><h2>恢复玩家座位时，管理权限是否随之转移？</h2>
<p>对比本地服务端的真实事件响应。旧版固定口令用随机测试值替代，保留原验证逻辑。</p>
${pair('AV-003', d => '<h3>'+(d.newConnectionList==='error'?'新连接需要重新授权':'新连接可直接读取房间')+'</h3>'+result('未配置时使用默认值',d.withoutConfiguration?'接受':'拒绝')+result('已配置 · 错误口令',d.wrong?'接受':'拒绝')+result('已配置 · 正确口令',d.correct?'接受':'拒绝')+result('合法玩家恢复座位',d.playerRecovery==='rejoined'?'成功':'失败')+result('新连接读取房间列表',d.newConnectionList==='error'?'拒绝':'允许'))}
<div class="note">另用浏览器验证管理员页面。连接中断后房间列表消失，重新验证成功后可查看五人房间。</div></section>
<section><h2>复验范围</h2><p>本地 Chrome 移动视口和 Socket.IO 客户端。未部署，也未测试真机 Safari。清除标签页存储、换设备或丢失最新凭证后，不能仅凭昵称恢复座位。正式发布前须配置新口令才能启用管理功能。</p>
${evidence('展开本轮 7 项测试日志','regression.txt')}</section>
<section><small>QA 01　 /　 上轮截图</small><h2>AV-004 · 信息面板滚动</h2>
<p>两次采集的界面代码相同。旧测试日志在修复前保存，基线图片在测试文件编辑后补拍。实际修复的是过时的测试断言。</p>
<div class="pair">${['before','after'].map(stage => '<article><b>'+stage.toUpperCase()+'</b>'+['top','bottom','history'].map(s=>image('AV-004/'+stage+'/'+s+'.png',s)).join('')+'</article>').join('')}</div></section></html>`;
write('qa-02.html',report);
(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({ viewport:{width:960,height:1150} });
    await page.goto(pathToFileURL(path.join(root,'qa-02.html')).href);
    if (!await page.evaluate(() => document.images.length === 8 && [...document.images].every(i=>i.naturalWidth))) throw Error('Missing image');
    for (const id of ['seat','admin']) {
      await page.locator('#'+id).screenshot({path:path.join(root,id+'.png')});
    }
    await page.setViewportSize({width:375,height:720});
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Horizontal overflow');
  } finally { await browser.close(); }
})();
