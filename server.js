const express=require('express'),multer=require('multer'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {DatabaseSync}=require('node:sqlite');
const DIR=process.env.DATA_DIR||path.join(__dirname,'data'),UP=path.join(DIR,'uploads');
const R=process.env.RESET_DATA,MARK=path.join(DIR,'reset');
if(R&&!(fs.existsSync(MARK)&&fs.readFileSync(MARK,'utf8')===R)){for(const f of ['aura.db','aura.db-wal','aura.db-shm','uploads'])fs.rmSync(path.join(DIR,f),{recursive:true,force:true});fs.mkdirSync(DIR,{recursive:true});fs.writeFileSync(MARK,R)}
fs.mkdirSync(UP,{recursive:true});
const db=new DatabaseSync(path.join(DIR,'aura.db'));
const run=(q,...a)=>db.prepare(q).run(...a),get=(q,...a)=>db.prepare(q).get(...a),all=(q,...a)=>db.prepare(q).all(...a);
db.exec(`PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT,username TEXT UNIQUE,email TEXT UNIQUE,pass TEXT,bio TEXT DEFAULT '',avatar TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid INTEGER);
CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY,uid INTEGER,text TEXT,media TEXT,type TEXT,created INTEGER);
CREATE TABLE IF NOT EXISTS likes(pid INTEGER REFERENCES posts ON DELETE CASCADE,uid INTEGER,PRIMARY KEY(pid,uid));
CREATE TABLE IF NOT EXISTS views(pid INTEGER REFERENCES posts ON DELETE CASCADE,uid INTEGER,PRIMARY KEY(pid,uid));
CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY,pid INTEGER REFERENCES posts ON DELETE CASCADE,uid INTEGER,text TEXT,created INTEGER);
CREATE TABLE IF NOT EXISTS follows(a INTEGER,b INTEGER,PRIMARY KEY(a,b));`);
for(const c of ['users ADD banned INTEGER DEFAULT 0','users ADD verified INTEGER DEFAULT 0','users ADD created INTEGER DEFAULT 0','posts ADD pinned INTEGER DEFAULT 0'])try{db.exec('ALTER TABLE '+c)}catch{}
db.exec('CREATE TABLE IF NOT EXISTS notice(text TEXT)');
const OWNER='umarat552@gmail.com';
for(const c of ["banner TEXT DEFAULT ''","ban_until INTEGER DEFAULT 0","ban_reason TEXT DEFAULT ''"])try{db.exec('ALTER TABLE users ADD '+c)}catch{}
db.exec(`CREATE TABLE IF NOT EXISTS bells(a INTEGER,b INTEGER,PRIMARY KEY(a,b));CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY,uid INTEGER,text TEXT,created INTEGER,seen INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS subs(endpoint TEXT PRIMARY KEY,uid INTEGER,data TEXT);CREATE TABLE IF NOT EXISTS support(id INTEGER PRIMARY KEY,uid INTEGER,adm INTEGER,text TEXT,created INTEGER);
CREATE TABLE IF NOT EXISTS reviews(uid INTEGER PRIMARY KEY,stars INTEGER,text TEXT,created INTEGER);CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT);`);
const webpush=require('web-push');
if(!get("SELECT 1 FROM kv WHERE k='vapid'"))run("INSERT INTO kv VALUES('vapid',?)",JSON.stringify(webpush.generateVAPIDKeys()));
const VAPID=JSON.parse(get("SELECT v FROM kv WHERE k='vapid'").v);webpush.setVapidDetails('mailto:'+OWNER,VAPID.publicKey,VAPID.privateKey);
const push=(uid,body)=>all('SELECT * FROM subs WHERE uid=?',uid).forEach(x=>webpush.sendNotification(JSON.parse(x.data),JSON.stringify({body})).catch(e=>{if([404,410].includes(e.statusCode))run('DELETE FROM subs WHERE endpoint=?',x.endpoint)}));
const TYPES={'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','image/gif':'.gif','video/mp4':'.mp4','video/webm':'.webm','video/quicktime':'.mov'};
const upload=multer({storage:multer.diskStorage({destination:UP,filename:(r,f,cb)=>cb(null,crypto.randomUUID()+TYPES[f.mimetype])}),limits:{fileSize:50e6},
 fileFilter:(r,f,cb)=>TYPES[f.mimetype]?cb(null,true):cb(new Error('Этот формат не поддерживается'))});
const app=express();app.set('trust proxy',1);app.use(express.json());
app.use((q,s,n)=>{s.set('X-Content-Type-Options','nosniff');q.body=q.body||{};n()});
app.use('/uploads',express.static(UP,{maxAge:'30d',immutable:true}));
app.use(express.static(path.join(__dirname,'public')));
const token=q=>(q.headers.cookie||'').match(/(?:^|; )sid=([a-f0-9]+)/)?.[1];
const auth=(q,s,n)=>{const r=token(q)&&get('SELECT s.uid,u.email,u.banned FROM sessions s JOIN users u ON u.id=s.uid WHERE token=?',token(q));if(!r)return s.status(401).json({error:'Войдите в аккаунт'});if(r.banned){const u=get('SELECT ban_until until,ban_reason reason FROM users WHERE id=?',r.uid);
 if(u.until&&u.until<Date.now())run('UPDATE users SET banned=0 WHERE id=?',r.uid);else if(!/^\/api\/(support|logout)/.test(q.path))return s.status(403).json({error:'Аккаунт заблокирован',ban:u})}q.uid=r.uid;q.owner=r.email===OWNER;n()};
const fail=(s,m)=>s.status(400).json({error:m});
const str=(v,n)=>String(v||'').trim().slice(0,n);
const drop=f=>f&&fs.rm(path.join(UP,path.basename(f)),()=>{});
const hash=(p,salt=crypto.randomBytes(16).toString('hex'))=>salt+':'+crypto.scryptSync(p,salt,64).toString('hex');
const AP=(process.env.ADMIN_PASSWORD||'').trim();
const NOAP='Пароль владельца не задан. Добавьте ADMIN_PASSWORD в Render → Environment и перезапустите сервис';
console.log(AP?'Owner account ready':'ADMIN_PASSWORD is not set');
if(AP){let o=get('SELECT * FROM users WHERE email=?',OWNER);
 if(!o)run('INSERT INTO users(name,username,email,pass,bio,created) VALUES(?,?,?,?,?,?)','Umarat',get("SELECT 1 FROM users WHERE username='umarat'")?'aura_owner':'umarat',OWNER,hash(AP),'Основатель Aura',Date.now());
 else if(hash(AP,o.pass.split(':')[0])!==o.pass){run('UPDATE users SET pass=? WHERE id=?',hash(AP),o.id);run('DELETE FROM sessions WHERE uid=?',o.id)}}
const login=(q,s,uid)=>{const t=crypto.randomBytes(32).toString('hex');run('INSERT INTO sessions VALUES(?,?)',t,uid);
 s.cookie('sid',t,{httpOnly:true,sameSite:'lax',secure:q.secure,maxAge:2592e6});s.json({ok:1})};
const UNAME=/^[a-z0-9_.]{3,20}$/;
app.post('/api/register',(q,s)=>{const b=q.body,name=str(b.name,40),u=str(b.username,20).toLowerCase(),e=str(b.email,100).toLowerCase(),p=String(b.password||'');
 if(!name)return fail(s,'Введите имя');if(!UNAME.test(u))return fail(s,'Юз: 3–20 латинских букв, цифр, _ или .');
 if(!/^\S+@\S+\.\S+$/.test(e))return fail(s,'Проверьте почту');if(p.length<6||p.length>100)return fail(s,'Пароль: от 6 символов');
 if(e===OWNER)return fail(s,AP?'Это почта владельца: нажмите «Вход»':NOAP);
 if(get('SELECT 1 FROM users WHERE username=? OR email=?',u,e))return fail(s,'Юз или почта уже заняты');
 login(q,s,run('INSERT INTO users(name,username,email,pass,created) VALUES(?,?,?,?,?)',name,u,e,hash(p),Date.now()).lastInsertRowid)});
app.post('/api/login',(q,s)=>{const u=get('SELECT * FROM users WHERE email=?',str(q.body.email,100).toLowerCase()),p=String(q.body.password||'').slice(0,100);
 if(!AP&&str(q.body.email,100).toLowerCase()===OWNER)return fail(s,NOAP);
 if(!u||hash(p,u.pass.split(':')[0])!==u.pass)return fail(s,'Неверная почта или пароль');login(q,s,u.id)});
app.post('/api/logout',auth,(q,s)=>{run('DELETE FROM sessions WHERE token=?',token(q));s.clearCookie('sid');s.json({ok:1})});
const profile=(id,me)=>get(`SELECT id,name,username,bio,avatar,banner,verified,EXISTS(SELECT 1 FROM bells WHERE a=$me AND b=u.id) bell,email='umarat552@gmail.com' owner,
 (SELECT COUNT(*) FROM follows WHERE b=u.id) followers,(SELECT COUNT(*) FROM follows WHERE a=u.id) following,
 (SELECT COUNT(*) FROM posts WHERE uid=u.id) posts,EXISTS(SELECT 1 FROM follows WHERE a=$me AND b=u.id) followed FROM users u WHERE id=$id`,{$me:me,$id:id});
app.get('/api/me',auth,(q,s)=>s.json({...profile(q.uid,q.uid),notice:get('SELECT text FROM notice')?.text||'',unread:get('SELECT COUNT(*) n FROM notes WHERE uid=? AND seen=0',q.uid).n}));
app.get('/api/users/:id',auth,(q,s)=>{const u=profile(+q.params.id,q.uid);u?s.json(u):s.status(404).json({error:'Профиль не найден'})});
app.get('/api/search',auth,(q,s)=>s.json(all("SELECT id,name,username,avatar,verified,email='umarat552@gmail.com' owner FROM users WHERE instr(username,?) OR instr(name,?) LIMIT 20",str(q.query.q,40).toLowerCase(),str(q.query.q,40))));
app.post('/api/me',auth,upload.fields([{name:'avatar',maxCount:1},{name:'banner',maxCount:1}]),(q,s)=>{const name=str(q.body.name,40),u=str(q.body.username,20).toLowerCase(),a=q.files?.avatar?.[0],b=q.files?.banner?.[0],old=get('SELECT avatar,banner FROM users WHERE id=?',q.uid);
 const bad=!name?'Введите имя':!UNAME.test(u)?'Юз: 3–20 латинских букв, цифр, _ или .':get('SELECT 1 FROM users WHERE username=? AND id<>?',u,q.uid)?'Этот юз занят':[a,b].some(f=>f&&!f.mimetype.startsWith('image/'))?'Нужно фото':'';
 if(bad){drop(a?.filename);drop(b?.filename);return fail(s,bad)}
 run('UPDATE users SET name=?,username=?,bio=?,avatar=?,banner=? WHERE id=?',name,u,str(q.body.bio,200),a?'/uploads/'+a.filename:old.avatar,b?'/uploads/'+b.filename:old.banner,q.uid);if(a)drop(old.avatar);if(b)drop(old.banner);s.json({ok:1})});
app.post('/api/users/:id/follow',auth,(q,s)=>{const b=+q.params.id;if(b===q.uid||!get('SELECT 1 FROM users WHERE id=?',b))return fail(s,'Нельзя подписаться');
 if(!run('DELETE FROM follows WHERE a=? AND b=?',q.uid,b).changes)run('INSERT INTO follows VALUES(?,?)',q.uid,b);s.json(profile(b,q.uid))});
app.get('/api/posts',auth,(q,s)=>{const w=['p.id<?'],a=[q.uid,+q.query.before||1e15];
 if(+q.query.user){w.push('p.uid=?');a.push(+q.query.user)}if(q.query.feed){w.push('p.uid IN(SELECT b FROM follows WHERE a=?)');a.push(q.uid)}
 const main=!+q.query.user&&!q.query.feed;if(main)w.push('p.pinned=0');
 const sel=(w,a,n)=>all(`SELECT p.*,u.name,u.username,u.avatar,u.verified,u.email='umarat552@gmail.com' owner,(SELECT COUNT(*) FROM likes WHERE pid=p.id) likes,EXISTS(SELECT 1 FROM likes WHERE pid=p.id AND uid=?) liked,
 (SELECT COUNT(*) FROM comments WHERE pid=p.id) comments,(SELECT COUNT(*) FROM views WHERE pid=p.id) views FROM posts p JOIN users u ON u.id=p.uid WHERE ${w.join(' AND ')} ORDER BY p.id DESC LIMIT ${n}`,...a);
 s.json([...(main&&!q.query.before?sel(['p.pinned=1'],[q.uid],5):[]),...sel(w,a,15)])});
app.post('/api/posts',auth,upload.single('media'),(q,s)=>{const t=str(q.body.text,2000),f=q.file;if(!t&&!f)return fail(s,'Добавьте текст, фото или видео');
 run('INSERT INTO posts(uid,text,media,type,created) VALUES(?,?,?,?,?)',q.uid,t,f?'/uploads/'+f.filename:'',f?f.mimetype.split('/')[0]:'',Date.now());
 const text=get('SELECT name FROM users WHERE id=?',q.uid).name+': новая публикация';for(const x of all('SELECT a FROM bells b JOIN users u ON u.id=b.a WHERE b=? AND u.banned=0',q.uid)){run('INSERT INTO notes(uid,text,created) VALUES(?,?,?)',x.a,text,Date.now());push(x.a,text)}s.json({ok:1})});
app.param('pid',(q,s,n,id)=>{q.post=get('SELECT * FROM posts WHERE id=?',+id);q.post?n():s.status(404).json({error:'Пост удалён'})});
app.delete('/api/posts/:pid',auth,(q,s)=>{if(q.post.uid!==q.uid&&!q.owner)return fail(s,'Это не ваш пост');run('DELETE FROM posts WHERE id=?',q.post.id);drop(q.post.media);s.json({ok:1})});
app.post('/api/posts/:pid/like',auth,(q,s)=>{const id=q.post.id,off=run('DELETE FROM likes WHERE pid=? AND uid=?',id,q.uid).changes;if(!off)run('INSERT INTO likes VALUES(?,?)',id,q.uid);
 s.json({liked:!off,likes:get('SELECT COUNT(*) n FROM likes WHERE pid=?',id).n})});
app.post('/api/posts/:pid/view',auth,(q,s)=>{run('INSERT OR IGNORE INTO views VALUES(?,?)',q.post.id,q.uid);s.json({views:get('SELECT COUNT(*) n FROM views WHERE pid=?',q.post.id).n})});
app.get('/api/posts/:pid/comments',auth,(q,s)=>s.json(all("SELECT c.*,u.name,u.avatar,u.verified,u.email='umarat552@gmail.com' owner FROM comments c JOIN users u ON u.id=c.uid WHERE pid=? ORDER BY c.id",q.post.id)));
app.post('/api/posts/:pid/comments',auth,(q,s)=>{const t=str(q.body.text,500);if(!t)return fail(s,'Напишите комментарий');run('INSERT INTO comments(pid,uid,text,created) VALUES(?,?,?,?)',q.post.id,q.uid,t,Date.now());s.json({ok:1})});
app.delete('/api/comments/:id',auth,(q,s)=>{run('DELETE FROM comments WHERE id=? AND (uid=? OR ?)',+q.params.id,q.uid,+q.owner);s.json({ok:1})});
app.post('/api/password',auth,(q,s)=>{const u=get('SELECT pass FROM users WHERE id=?',q.uid),o=String(q.body.old||'').slice(0,100),p=String(q.body.password||'');
 if(q.owner)return fail(s,'Пароль владельца меняется в ADMIN_PASSWORD');if(hash(o,u.pass.split(':')[0])!==u.pass)return fail(s,'Старый пароль неверен');
 if(p.length<6||p.length>100)return fail(s,'Пароль: от 6 символов');run('UPDATE users SET pass=? WHERE id=?',hash(p),q.uid);run('DELETE FROM sessions WHERE uid=? AND token<>?',q.uid,token(q));s.json({ok:1})});
const admin=[auth,(q,s,n)=>q.owner?n():s.status(403).json({error:'Только для владельца'})];
app.get('/api/admin',admin,(q,s)=>{const c=t=>get('SELECT COUNT(*) n FROM '+t).n,day=Date.now()-864e5;
 s.json({stats:{Люди:c('users'),Посты:c('posts'),Лайки:c('likes'),Комментарии:c('comments'),Просмотры:c('views'),'Новые за сутки':c('users WHERE created>'+day)},
 week:[6,5,4,3,2,1,0].map(i=>c(`posts WHERE created>${day-i*864e5} AND created<=${Date.now()-i*864e5}`)),
 users:all('SELECT id,name,username,email,avatar,banned,verified FROM users WHERE email<>? ORDER BY id DESC LIMIT 200',OWNER)})});
app.post('/api/admin/notice',admin,(q,s)=>{run('DELETE FROM notice');const t=str(q.body.text,300);if(t)run('INSERT INTO notice VALUES(?)',t);s.json({ok:1})});
app.post('/api/admin/pin/:pid',admin,(q,s)=>{run('UPDATE posts SET pinned=1-pinned WHERE id=?',q.post.id);s.json({ok:1})});
app.post('/api/admin/users/:id/:act',admin,(q,s)=>{const id=+q.params.id,a=q.params.act,u=get('SELECT * FROM users WHERE id=?',id);if(!u||u.email===OWNER)return fail(s,'Недоступно');
 if(a==='ban'){const d=Math.max(0,+q.body.days||0);run('UPDATE users SET banned=?,ban_until=?,ban_reason=? WHERE id=?',u.banned?0:1,d?Date.now()+d*864e5:0,str(q.body.reason,200),id)}
 if(a==='verify')run('UPDATE users SET verified=1-verified WHERE id=?',id);
 if(a==='delete'){all('SELECT media FROM posts WHERE uid=?',id).forEach(p=>drop(p.media));drop(u.avatar);drop(u.banner);for(const t of ['subs','support','reviews','notes'])run(`DELETE FROM ${t} WHERE uid=?`,id);run('DELETE FROM bells WHERE a=? OR b=?',id,id);
  for(const t of ['posts','likes','views','comments','sessions'])run(`DELETE FROM ${t} WHERE uid=?`,id);run('DELETE FROM follows WHERE a=? OR b=?',id,id);run('DELETE FROM users WHERE id=?',id)}
 s.json({ok:1})});
app.post('/api/users/:id/bell',auth,(q,s)=>{const b=+q.params.id;const on=!run('DELETE FROM bells WHERE a=? AND b=?',q.uid,b).changes;if(on)run('INSERT INTO bells VALUES(?,?)',q.uid,b);s.json({on})});
app.get('/api/notes',auth,(q,s)=>{s.json(all('SELECT * FROM notes WHERE uid=? ORDER BY id DESC LIMIT 30',q.uid));run('UPDATE notes SET seen=1 WHERE uid=?',q.uid)});
app.get('/api/push',auth,(q,s)=>s.json({key:VAPID.publicKey}));
app.post('/api/push',auth,(q,s)=>{let h='';try{const u=new URL(q.body.endpoint);if(u.protocol==='https:')h=u.hostname}catch{}
 if(!/(^fcm\.googleapis\.com|\.push\.services\.mozilla\.com|\.push\.apple\.com|\.notify\.windows\.com)$/.test(h))return fail(s,'Браузер не поддерживается');run('INSERT OR REPLACE INTO subs VALUES(?,?,?)',q.body.endpoint,q.uid,JSON.stringify(q.body));s.json({ok:1})});
app.get('/api/support',auth,(q,s)=>s.json(all('SELECT * FROM support WHERE uid=? ORDER BY id',q.owner&&+q.query.uid||q.uid)));
app.post('/api/support',auth,(q,s)=>{const t=str(q.body.text,1000),to=q.owner&&+q.body.uid;if(!t)return fail(s,'Напишите сообщение');run('INSERT INTO support(uid,adm,text,created) VALUES(?,?,?,?)',to||q.uid,to?1:0,t,Date.now());if(to)push(to,'Поддержка ответила вам');s.json({ok:1})});
app.get('/api/threads',admin,(q,s)=>s.json(all('SELECT s.uid,u.name,s.text,s.adm FROM support s JOIN users u ON u.id=s.uid WHERE s.id IN(SELECT MAX(id) FROM support GROUP BY uid) ORDER BY s.id DESC')));
app.get('/api/reviews',(q,s)=>s.json(all('SELECT r.*,u.name FROM reviews r JOIN users u ON u.id=r.uid WHERE u.banned=0 ORDER BY r.created DESC LIMIT 30')));
app.post('/api/reviews',auth,(q,s)=>{const t=str(q.body.text,300);if(!t)return fail(s,'Напишите отзыв');run('INSERT OR REPLACE INTO reviews VALUES(?,?,?,?)',q.uid,Math.min(5,Math.max(1,+q.body.stars||5)),t,Date.now());s.json({ok:1})});
app.delete('/api/reviews/:id',admin,(q,s)=>{run('DELETE FROM reviews WHERE uid=?',+q.params.id);s.json({ok:1})});
app.use((e,q,s,n)=>fail(s,e.code==='LIMIT_FILE_SIZE'?'Файл больше 50 МБ':e.message));
app.listen(process.env.PORT||3000);
