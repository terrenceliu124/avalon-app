// Local offline evidence pack. Render after collecting the Playwright JSON and PNGs.
const { chromium } = require('../client/node_modules/playwright');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
process.chdir(__dirname);
const text = file => fs.readFileSync(file, 'utf8');
const data = file => JSON.parse(text(file + '.json'));
const picture = (file, alt) => '<img alt="'+alt+'" src="data:image/png;base64,'+fs.readFileSync(file+'.png').toString('base64')+'">';
const details = (name, log) => '<details><summary>'+name+'</summary><pre>'+log.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</pre></details>';
const value = (label, v) => '<div class="row"><span>'+label+'</span><strong>'+v+'</strong></div>';
const compare = (id, fn) => '<div class="pair">'+['before','after'].map((stage,i) => {
  const file = id + stage;
  return '<article><small>'+(i?'AFTER　修复后':'BEFORE　修复前')+'</small>'+fn(data(file),file,stage)+
    details('查看实测数据',text(file+'.json'))+'</article>';
}).join('')+'</div>';
const tests = text('qa-03-tests.txt');
if (!tests.includes('14 passed')) throw Error('Check full regression results first');
const grace = text('AV-005/default-grace.txt').match(/handover after (\d+) ms/)[1] / 1000;
const report = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Avalon · 第三轮聚会体验验收</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:960px;background:#f4f5f8;color:#17223a;font:16px/1.6 system-ui,sans-serif}
header,section{padding:22px 30px}header{background:#152543;color:white}h1,h2,h3,p{margin:0 0 8px}h1{font-size:30px}h2{font-size:25px}p{color:#45546c}small{font-size:13px;letter-spacing:1px;font-weight:700;color:#54698e}header small{color:#b5d8fa}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:12px 0}
article{border-top:4px solid #a74532;border-radius:12px;background:white;padding:15px 20px;min-width:0}
article+article{border-color:#117259}article small{color:#a74532}article+article small{color:#117259}h3{font-size:20px;margin:4px 0 10px}
img{display:block;width:100%;max-width:272px;margin:10px auto;border-radius:9px}
.row{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid #e7ebf1;font-size:15px}
summary{cursor:pointer;color:#335c97;font-size:14px;padding:5px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}
section{border-bottom:1px solid #d2dbe6}.note{background:#e2ebf9;border-radius:10px;padding:12px 16px;color:#243c60;font-size:15px}
@media(max-width:660px){section,header{padding:16px}.pair{grid-template-columns:1fr}h1{font-size:24px}h2{font-size:21px}}
</style>
<header><small>AVALON　 /　 QA 03　 /　 本地验收</small>
<h1>五人聚会中途离开，回来还能继续吗？</h1>服务端 50 / 50　　前端 28 / 28　　Playwright 14 / 14　　生产构建通过</header>
<section id="resume"><small>AV-010　 /　 误关标签页</small><h2>回到同一浏览器，打开原网站</h2>
<p>发牌后 Eve 误关页面。以下截图来自两局独立的五人测试，均在重开首页时采集。</p>
${compare('AV-010/', (d,f) => '<h3>'+(d.resumeOffered?'点击 Resume game 回到原座位':'首页没有找回座位的入口')+'</h3>'+picture(f,f)+value('原身份',d.sameRole?'已恢复':'无法恢复'))}
<div class="note">离线座位凭证有效期 4 小时，房间仍需存在。已在线的座位不能用此入口接管。共用浏览器时可以选择 Forget on this device。</div></section>
<section id="privacy"><small>AV-010　 /　 切后台</small><h2>翻开身份牌后切去回消息</h2>
<p>模拟页面隐藏与返回。身份为测试玩家随机分配，比较的是牌面是否遮住。另一次测试让界面漏收发牌事件，再切回页面。</p>
${compare('AV-010/privacy-', (d,f,s) => '<h3>'+(d.cardCovered?'身份牌自动盖回':'身份牌仍然翻开')+'</h3>'+picture(f,f)+value('私人信息面板',d.panelClosed?'已收起':'仍打开')+value('漏收发牌后返回',data('AV-010/missed-'+s).sameRole?'恢复本人身份':'仍在大厅')+details('漏收发牌记录',text('AV-010/missed-'+s+'.json')))}
</section>
<section id="network"><small>AV-006　 /　 连续断网与弱网</small>
<h2>第一次重连的确认消息没能送达</h2><p>服务器已更新凭证，玩家此时再次掉线。由另一位玩家记录在线人数。</p>
${compare('AV-006/', d=>'<h3>'+d.onlinePlayers+' / 5 人在线</h3>'+value('自动恢复原角色',d.sameRole?'成功':'失败'))}
<h2>投完票连续断网三次，再误关标签页</h2><p>Chrome 设置 350 ms 延迟，下载 64 KB/s，上传 32 KB/s。计时从观察者获知离线到确认恢复，含轮询等待，单次测量用于复现。</p>
${compare('AV-006/slow-', d=>d.samples.map(m=>value('第 '+m.cycle+' 次恢复 · '+(m.observedMs/1000).toFixed(1)+' 秒',m.seats+' 席 / '+m.votes+' 票')).join('')+value('关页重开后',d.resumedVoteAndReachedQuest?'原票只计一次，进入任务':'无法继续'))}
</section>
<section id="host"><small>AV-005　 /　 房主接管</small><h2>手动转交后，新房主又掉线</h2>
<p>Ada 把房主交给 Ben，自己刷新。随后 Ben 离线。两次对照使用 5 秒测试宽限期，旧版观察 9 秒仍未接管。</p>
${compare('AV-005/', d=>value('手动转交后',d.manualHost)+value('Ada 刷新后',d.returnedHost)+value('Ben 刚离线',d.offlineHost)+value('超出宽限期',d.takeoverHost+(d.takeoverHost==='Ben'?'（离线）':'（在线）'))+value('Ben 回来后',d.hostAfterRecovery))}
<div class="note">另外按默认的 30 秒宽限期实测，观察者在约 ${grace.toFixed(1)} 秒后看见 Ada 接管。Ben 回来后，Ada 仍能推进到夜晚。这里只转移房主权限，队长、玩家身份和投票不变。</div>
${details('展开默认宽限期测试日志',text('AV-005/default-grace.txt'))}</section>
<section><h2>验收范围</h2><p>本地 Chrome 移动尺寸，使用独立浏览器上下文、模拟可见性事件、限制网络和指定消息丢失。未覆盖真机 Safari、系统锁屏截图或强制杀进程。切换设备或清除网站存储无法恢复，全部离线约五分钟后房间可能被回收。</p>
${details('展开完整回归记录',tests)}</section></html>`;
fs.writeFileSync('qa-03.html', report);
(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({ viewport:{width:960,height:1150} });
    await page.goto(pathToFileURL(path.resolve('qa-03.html')).href);
    if (!await page.evaluate(() => document.images.length === 4 && [...document.images].every(i=>i.naturalWidth))) throw Error('Missing image');
    for (const id of ['resume','privacy','network','host']) await page.locator('#'+id).screenshot({ path:'qa-03-'+id+'.png' });
    await page.setViewportSize({width:375,height:720});
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Horizontal overflow');
  } finally { await browser.close(); }
})();
