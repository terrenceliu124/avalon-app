const fs = require('node:fs')
const { chromium } = require('../client/node_modules/playwright')
const { pathToFileURL } = require('node:url')
process.chdir(__dirname)
const cases = [
 ['024','整桌开新房','只有房主进入新房（1/5）','五人原连接、原顺序进入新房（5/5）','房主点击一次，全桌在线真人自动进入同一大厅。主动离桌、离线和机器人不占座。新房清空角色、投票和历史，开局重新发牌。'],
 ['023','离线玩家换设备','同名加入被拒绝','房主核验后回到原座，反对票保留','原浏览器优先使用 Resume game。新设备填原房号和昵称，房主在 Game info → Room → Verify player 当面核对六位码，两分钟内有效。旧凭证失效，原身份与投票保持不变。'],
 ['021','同标签开下一局','只能先返回首页','沿用昵称创建新房或加入其他房间','此处保留早期入口截图，当前换房行为见 AV-024。加入另一房间会保留昵称。'],
 ['022','离线座位占用大厅','房主不能清理离线座位','确认移除后可重新加入','仅在大厅开放移除。五人减到四人后暂停开局。在线玩家不可被移除，非房主操作被拒绝。'],
 ['020','首位队长','Ben 排第一，仍由房主 Ada 提案','首轮由 Ben 提案，否决后轮到 Ada','两局的前两席都是 Ben、Ada。修复后五个客户端一致，服务器也拒绝房主越位提案。另用相同名单和角色池开 120 局，每个位置都拿到过全部五种角色。'],
 ['016','服务器重启','首次重启后 0/5 恢复','三次重启均 5/5 回到原局','截图记录第一次重启。第二次在出牌后强杀服务，第三次先关闭所有标签。已投票和已出的牌都不能改，队长和任务结果保留。基线第一次即中断，后两个场景无法继续。'],
 ['017','切回任务页面','Fail 按钮暴露邪恶阵营','两方先看到相同的揭牌按钮','模拟页面隐藏和返回。主动揭牌后好人只能出成功，邪恶玩家可任选。只向全桌公布失败牌数量。'],
 ['018','同一人被提名两次','重复名单进入投票','服务器拒绝，保留组队阶段','向服务器提交两次 Ada。修复后房主仍可正常组队，避免等待同一人交两张任务牌。'],
 ['019','奥伯龙夜间指令','主持词要求奥伯龙不举手','向梅林举手，邪恶同伴看不到他','五人局恢复到第四段指令，核对梅林、刺客和奥伯龙三方视野。莫德雷德仍不向梅林举手。']
]
const card = ([id,title,b,a,n,s='']) => {
 const pair = ['before','after'].map((k,i)=>{
 const file='AV-'+id+'/'+k+s
 const data=JSON.parse(fs.readFileSync(file+'.json'))
 return '<div><strong>'+['修复前','修复后'][i]+'</strong> '+[b,a][i]+'<img alt="'+title+k+'" src="data:image/png;base64,'+fs.readFileSync(file+'.png').toString('base64')+'"><details><summary>测试记录</summary><pre>'+JSON.stringify(data,null,2)+'</pre></details></div>'
 }).join('')
 return '<section id="av'+id+s+'"><small>AV-'+id+'</small><h2>'+title+'</h2><article>'+pair+'</article><footer>'+n+'</footer></section>'
}
fs.writeFileSync('qa-05.html',`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Avalon · 第五轮验收</title><style>
body{background:#edf1f6;color:#17263c;font:15px/1.6 system-ui;margin:0 auto;max-width:960px}
section{padding:24px;background:white;margin:16px 0}
#summary{background:#10243c;color:white}small{color:#22726f;font-weight:700;letter-spacing:2px}#summary small{color:#83e4cf}
h1,h2{margin:4px 0 16px}article,a{display:grid;grid-template-columns:1fr 1fr;gap:16px}
a{grid-template-columns:1fr 1.25fr 1.65fr;color:white;text-decoration:none;padding:12px 0;border-top:1px solid #395068}
a label{cursor:pointer}a span{color:#ffb4a6}a b{color:#87ead2}strong{color:#b83a31}div+div strong{color:#087164}
img{display:block;width:100%;max-width:300px;margin:14px auto;border-radius:12px}footer{margin-top:14px;font-size:14px;opacity:.8}
summary{cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere}div{min-width:0}
@media(max-width:700px){article,a{grid-template-columns:1fr;gap:6px}section{padding:16px}h1{font-size:24px}}
</style><section id="summary"><small>AVALON　 /　 SPRINT 05</small><h1>对局恢复与规则验收</h1>`+cases.map(([id,t,b,a,n,s=''])=>'<a href="#av'+id+s+'"><label>AV-'+id+'　'+t+'</label><span>'+b+'</span><b>'+a+'</b></a>').join('')+'<footer>修复前 86b6bfe（020–024 为第五轮对应改动前）　→　修复后 codex/feature-sprint-5 本地版　 ·　 点击各行查看截图与记录<br>本地独占数据目录 · Chrome 与 WebKit 手机模拟 · 未在真机或线上强杀服务</footer></section>'+cases.map(card).join('')+'</html>')
;(async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try {
 const page=await browser.newPage({viewport:{width:960,height:1100}})
 await page.goto(pathToFileURL('qa-05.html').href)
 if(!await page.evaluate(count=>document.images.length===count && [...document.images].every(i=>i.naturalWidth),cases.length*2)) throw Error('Missing images')
 for(const section of await page.locator('section').all()) await section.screenshot({path:'qa-05-'+await section.getAttribute('id')+'.png'})
 await page.setViewportSize({width:375,height:720})
 if(await page.evaluate(()=>document.documentElement.scrollWidth>375)) throw Error('Overflow')
 } finally {await browser.close()}
})()
