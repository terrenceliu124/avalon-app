const fs = require('node:fs')
const { chromium } = require('../client/node_modules/playwright')
const { pathToFileURL } = require('node:url')
process.chdir(__dirname)
const cases = [
 ['011','两人离席','投票卡在 4/5，无法继续','房主确认接管，收齐 5 票，原反对票保留','默认离线满 60 秒才可操作，测试缩短为 1 秒。机器人接管后原玩家无法回座。'],
 ['012','投票请求丢失','按钮锁住，投票无法完成','核对记录后允许重试，投票完成','另测仅丢回执，反对票只提交一次。'],
 ['012','任务牌请求丢失','任务牌未送达，无法重试','确认未收牌后解锁，重新出牌成功','和投票使用相同的提交状态核对逻辑。','-quest'],
 ['013','夜间语音中断','刷新后丢失第二段进度','重播第二段，随后进入第三段','使用真实音频文件模拟播放中断。另测更换房主后旧播放器停止。'],
 ['015','五人关闭页面 6 分钟','房间被清理，0/5 恢复','5/5 回到原座位，身份一致','仅推进服务端清理时钟。原浏览器凭证需有效，服务重启会丢失内存中的房间。']
]
const card = ([id,title,b,a,n,s='']) => {
 const pair = ['before','after'].map((k,i)=>{
 const file='AV-'+id+'/'+k+s
 const data=JSON.parse(fs.readFileSync(file+'.json'))
 return '<div><strong>'+['修复前','修复后'][i]+'</strong> '+[b,a][i]+'<img alt="'+title+k+'" src="data:image/png;base64,'+fs.readFileSync(file+'.png').toString('base64')+'"><details><summary>测试记录</summary><pre>'+JSON.stringify(data,null,2)+'</pre></details></div>'
 }).join('')
 return '<section id="av'+id+s+'"><small>AV-'+id+'</small><h2>'+title+'</h2><article>'+pair+'</article><footer>'+n+'</footer></section>'
}
fs.writeFileSync('qa-04.html',`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Avalon · 第四轮验收</title><style>
body{background:#edf1f6;color:#17263c;font:15px/1.6 system-ui;margin:0 auto;max-width:960px}
section{padding:24px;background:white;margin:16px 0}
#summary{background:#10243c;color:white}small{color:#22726f;font-weight:700;letter-spacing:2px}#summary small{color:#83e4cf}
h1,h2{margin:4px 0 16px}article,a{display:grid;grid-template-columns:1fr 1fr;gap:16px}
a{grid-template-columns:1fr 1.25fr 1.65fr;color:white;text-decoration:none;padding:12px 0;border-top:1px solid #395068}
a span{color:#ffb4a6}a b{color:#87ead2}strong{color:#b83a31}div+div strong{color:#087164}
img{display:block;width:100%;max-width:270px;margin:14px auto;border-radius:12px}footer{margin-top:14px;font-size:14px;opacity:.8}
summary{cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere}div{min-width:0}
@media(max-width:700px){article,a{grid-template-columns:1fr;gap:6px}section{padding:16px}h1{font-size:24px}}
</style><section id="summary"><small>AVALON　 /　 SPRINT 04</small><h1>五人对局 · 中断恢复</h1>`+cases.map(([id,t,b,a,n,s=''])=>'<a href="#av'+id+s+'"><label>AV-'+id+'　'+t+'</label><span>'+b+'</span><b>'+a+'</b></a>').join('')+'<footer>修复前 01ca0cb　→　修复后 codex/fix-sprint-4 本地版　 ·　 点击各行查看截图与记录</footer></section>'+cases.map(card).join('')+'</html>')
;(async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try {
 const page=await browser.newPage({viewport:{width:960,height:1100}})
 await page.goto(pathToFileURL('qa-04.html').href)
 if(!await page.evaluate(()=>document.images.length===10 && [...document.images].every(i=>i.naturalWidth))) throw Error('Missing images')
 for(const section of await page.locator('section').all()) await section.screenshot({path:'qa-04-'+await section.getAttribute('id')+'.png'})
 await page.setViewportSize({width:375,height:720})
 if(await page.evaluate(()=>document.documentElement.scrollWidth>375)) throw Error('Overflow')
 } finally {await browser.close()}
})()
