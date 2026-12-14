(() => {
const $=id=>document.getElementById(id), cfg=window.APP_CONFIG||{};
const configured=cfg.SUPABASE_URL&&!cfg.SUPABASE_URL.includes("YOUR-PROJECT")&&cfg.SUPABASE_ANON_KEY&&!cfg.SUPABASE_ANON_KEY.includes("YOUR_");
let db,user,nickname="",currentPost=null,photoFile=null,toastTimer;
const imageUrl=path=>db.storage.from("travel-photos").getPublicUrl(path).data.publicUrl;
function toast(msg){$("toast").textContent=msg;$("toast").classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("show"),3200)}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function switchView(view){document.querySelectorAll(".view").forEach(x=>x.classList.add("hidden"));$("view-"+view).classList.remove("hidden");document.querySelectorAll(".nav-btn").forEach(x=>x.classList.toggle("active",x.dataset.view===view));if(view==="profile")loadProfile();if(view==="explore")loadFeed()}
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>switchView(b.dataset.view)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>switchView(b.dataset.go)));
async function init(){
 if(!configured||!window.supabase){toast("請先設定 Supabase，依 README 完成資料庫設定。");return}
 db=window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true}});
 const existing=await db.auth.getSession();if(existing.error){toast("登入失敗："+existing.error.message);return}
 if(existing.data.session){user=existing.data.session.user}else{const {data,error}=await db.auth.signInAnonymously();if(error){toast("登入失敗："+error.message);return}user=data.user;}
 const {data:p}=await db.from("profiles").select("nickname").eq("id",user.id).maybeSingle();
 if(p?.nickname){nickname=p.nickname;$("user-name").textContent=nickname}else{$("nickname-dialog").showModal()}
 await loadFeed();await loadStats();
}
async function saveName(){
 const n=$("nickname-input").value.trim().replace(/\s+/g," ");
 if(!n||n.length>16){toast("暱稱需為 1～16 個字。");return false}
 const {error}=await db.rpc("set_nickname",{p_nickname:n});if(error){toast(error.message);return false}
 nickname=n;$("user-name").textContent=n;$("nickname-dialog").close();toast("暱稱已儲存！");return true;
}
$("save-nickname").addEventListener("click",async e=>{e.preventDefault();await saveName()});
$("change-name").addEventListener("click",()=>{if(!db)return;$("nickname-input").value=nickname;$("nickname-dialog").showModal()});
$("photo-file").addEventListener("change",e=>{
 const f=e.target.files[0];photoFile=f;if(!f){$("photo-preview").classList.add("hidden");return}
 if(!["image/jpeg","image/png","image/webp"].includes(f.type)||f.size>8*1024*1024){toast("請選擇 JPG、PNG 或 WEBP，且檔案小於 8MB。");e.target.value="";photoFile=null;return}
 const img=$("photo-preview");img.src=URL.createObjectURL(f);img.classList.remove("hidden");
});
$("upload-form").addEventListener("submit",async e=>{
 e.preventDefault();if(!user||!nickname){toast("請先設定暱稱。");$("nickname-dialog").showModal();return}
 const f=photoFile,country=$("country").value.trim(),city=$("city").value.trim(),place=$("place").value.trim(),caption=$("caption").value.trim();
 if(!f||!country||!city||!place){toast("請選擇照片並填寫國家、城市及景點。");return}
 const btn=$("publish");btn.disabled=true;btn.textContent="照片上傳中…";
 const ext=f.type==="image/png"?"png":f.type==="image/webp"?"webp":"jpg",path=`${user.id}/${crypto.randomUUID()}.${ext}`;
 const up=await db.storage.from("travel-photos").upload(path,f,{contentType:f.type,upsert:false});
 if(up.error){toast("照片上傳失敗："+up.error.message);btn.disabled=false;btn.textContent="發布照片，讓大家來猜 →";return}
 const {error}=await db.rpc("create_travel_post",{p_image_path:path,p_country:country,p_city:city,p_place:place,p_caption:caption});
 if(error){await db.storage.from("travel-photos").remove([path]);toast("發布失敗："+error.message)}
 else{toast("照片發布成功！等大家來猜地點吧。");$("upload-form").reset();$("photo-preview").classList.add("hidden");photoFile=null;switchView("explore")}
 btn.disabled=false;btn.textContent="發布照片，讓大家來猜 →";
});
async function loadFeed(){
 if(!db)return;const box=$("feed");box.innerHTML='<div class="loading">正在載入照片…</div>';
 let q=db.from("travel_feed").select("*").order("created_at",{ascending:false}).limit(60);
 const {data,error}=await q;if(error){box.innerHTML='<div class="loading">照片載入失敗，請稍後再試。</div>';return}
 const rows=data||[];if($("sort-feed").value==="popular")rows.sort((a,b)=>b.guess_count-a.guess_count);
 if(!rows.length){box.innerHTML='<div class="loading">目前還沒有旅遊照片，成為第一位分享旅程的人吧！</div>';return}
 box.innerHTML=rows.map(p=>{
 const own=p.user_id===user?.id, solved=p.revealed;
 return `<article class="photo-card"><img class="photo-image" src="${esc(imageUrl(p.image_path))}" alt="玩家分享的旅遊照片" loading="lazy"><div class="photo-body"><div class="photo-owner"><strong>${esc(p.nickname)}</strong><span>${new Date(p.created_at).toLocaleDateString("zh-TW")}</span></div><h3>${solved?"📍 "+esc(p.city)+" · "+esc(p.country)+" · "+esc(p.place):"❓ 你猜這是哪裡？"}</h3><p>${esc(p.caption||"這位旅人留下了一張照片，等你來探索。")}</p><div class="photo-meta"><span>💬 ${p.guess_count} 人猜過</span>${own?'<span>你的照片</span>':solved?'<span class="solved">答案已揭曉</span>':`<button class="guess-btn" data-guess="${p.id}">猜猜看 →</button>`}</div></div></article>`
 }).join("");
 box.querySelectorAll("[data-guess]").forEach(b=>b.addEventListener("click",()=>openGuess(rows.find(p=>p.id===b.dataset.guess))));
}
function openGuess(p){currentPost=p;$("guess-photo").innerHTML=`<img src="${esc(imageUrl(p.image_path))}" alt="待猜測照片">`;$("guess-caption").textContent=p.caption||"你覺得這張照片在哪裡？";$("guess-input").value="";$("guess-result").classList.add("hidden");$("guess-form").classList.remove("hidden");$("guess-dialog").showModal()}
$("close-guess").addEventListener("click",()=>$("guess-dialog").close());
$("guess-form").addEventListener("submit",async e=>{
 e.preventDefault();if(!currentPost||!user)return;const guess=$("guess-input").value.trim();if(!guess)return;
 const btn=$("send-guess");btn.disabled=true;btn.textContent="正在確認…";
 const {data,error}=await db.rpc("submit_travel_guess",{p_post_id:currentPost.id,p_guess:guess});
 btn.disabled=false;btn.textContent="送出答案";
 if(error){toast(error.message);return}
 $("guess-form").classList.add("hidden");const r=$("guess-result");r.classList.remove("hidden");
 if(data.correct){r.className="guess-result";r.innerHTML=`🎉 <strong>答對了！</strong><br>正確地點：${esc(data.country)}・${esc(data.city)}・${esc(data.place)}<br>你獲得 10 分！`}
 else{r.className="guess-result wrong";r.innerHTML=`再接再厲！這次沒有猜中。<br>你的答案：${esc(guess)}<br>正確地點：${esc(data.country)}・${esc(data.city)}・${esc(data.place)}`}
 await loadFeed();await loadStats();
});
async function loadStats(){
 if(!db)return;
 const {data,error}=await db.from("site_stats").select("*").single();
 if(error||!data)return;
 $("stat-posts").textContent=data.posts??0;$("stat-players").textContent=data.players??0;$("stat-guesses").textContent=data.guesses??0;
}
async function loadProfile(){
 if(!db||!user)return;
 const [{data:profile},{data:posts},{data:guesses}]=await Promise.all([
 db.from("profiles").select("points").eq("id",user.id).maybeSingle(),
 db.from("travel_feed").select("*").eq("user_id",user.id).order("created_at",{ascending:false}),
 db.from("my_guess_history").select("*").order("created_at",{ascending:false}).limit(50)
 ]);
 $("my-points").textContent=profile?.points??0;$("my-posts").textContent=posts?.length??0;$("my-correct").textContent=(guesses||[]).filter(g=>g.correct).length;
 $("my-posts-grid").innerHTML=posts?.length?posts.map(p=>`<article class="photo-card"><img class="photo-image" src="${esc(imageUrl(p.image_path))}" alt="我的旅遊照片"><div class="photo-body"><h3>${esc(p.country)}・${esc(p.city)}・${esc(p.place)}</h3><p>${esc(p.caption||"")}</p><div class="photo-meta"><span>${p.guess_count} 人猜過</span><span>${p.guess_count?"已有玩家猜題":"等待猜測"}</span></div></div></article>`).join(""):'<div class="loading">你還沒有分享照片。</div>';
 $("my-guesses").innerHTML=guesses?.length?guesses.map(g=>`<div class="photo-meta" style="padding:12px 0;border-bottom:1px solid #edf0ea"><span>${esc(g.guess)} → ${esc(g.correct?"答對":"未答對")} · ${esc(g.city||"答案未揭曉")}</span><span>${new Date(g.created_at).toLocaleDateString("zh-TW")}</span></div>`).join(""):'目前還沒有猜測紀錄。';
}
$("reload-feed").addEventListener("click",loadFeed);$("sort-feed").addEventListener("change",loadFeed);
init();
})();