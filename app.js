const CFG={phone:'+234 812 025 4775',whatsapp:'https://wa.me/2348120254775',transferAccount:{bank:'Moniepoint',name:'Pleasant 360 Limited',number:'5850289770'},email:'lauobeh@gmail.com',location:'Suite D, Agbara Estate Shopping Mall, Agbara, Ogun State',expansion:'Expanding soon to Alakija, Lagos',hours:'Monday–Saturday · 8:30 AM–8:00 PM'};
const $=s=>document.querySelector(s);
const memoryStorage={};
const storageGet=(type,key)=>{try{return window[type+'Storage'].getItem(key)}catch{return memoryStorage[type+':'+key]??null}};
const storageSet=(type,key,value)=>{try{window[type+'Storage'].setItem(key,value)}catch{memoryStorage[type+':'+key]=String(value)}};
const storageRemove=(type,key)=>{try{window[type+'Storage'].removeItem(key)}catch{delete memoryStorage[type+':'+key]}};
const L=(k,d)=>{try{return JSON.parse(storageGet('local',k))??d}catch{return d}};
const S=(k,v)=>storageSet('local',k,JSON.stringify(v));
const naira=n=>'₦'+Number(n).toLocaleString();
const localHosts=['localhost','127.0.0.1','[::1]'];
const REMOTE_API_ORIGIN='https://pleasant360limited-yehn.onrender.com';
let localApiOrigin;
const apiOrigin=()=>{if(!localHosts.includes(location.hostname))return Promise.resolve(REMOTE_API_ORIGIN);if(!localApiOrigin)localApiOrigin=fetch(location.origin+'/api/health').then(async r=>r.ok&&(await r.json()).ok?location.origin:REMOTE_API_ORIGIN).catch(()=>REMOTE_API_ORIGIN);return localApiOrigin};
const api=async(p,o={})=>{const origin=await apiOrigin(),token=storageGet('session','t'),r=await fetch(origin+'/api'+p,{...o,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:o.body&&JSON.stringify(o.body)}),d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Request failed');return d};
const pic=p=>(p.image?`<img src="${p.image}" alt="${p.name}" loading=lazy>`:'')+(p.image?'':(p.emoji||'🍽️'));
const cartN=()=>Object.values(L('p360_cart',{})).reduce((a,b)=>a+b,0);
function badge(){const e=$('#cn');if(e)e.textContent=cartN()}
function toast(m){const t=document.createElement('div');t.className='toast';t.textContent=m;document.body.append(t);setTimeout(()=>t.remove(),2200)}
function add(id){const c=L('p360_cart',{});c[id]=(c[id]||0)+1;S('p360_cart',c);badge();toast('Added to cart')}
const card=(p,full=true)=>`<article class=card><div class=pic>${pic(p)}<span class="badge ${p.status=='ready'?'':'o'}">${p.status=='ready'?'Ready now':'Made to order'}</span></div><div class=in><h3>${p.name}</h3>${full?`<p>${p.desc||''}</p>`:''}<div class=row><span class=price>${naira(p.price)}</span><button class="btn sm" onclick="add('${p._id}')">Add to cart</button></div></div></article>`;
async function menu(cat,el){let ps=[];try{ps=(await api('/products')).filter(p=>p.cat==cat)}catch{}
el.innerHTML=ps.length?ps.map(p=>card(p)).join(''):'<p>Nothing is available right now. Check back soon.</p>'}
const pages=[['index','Home'],['bakery','Bakery'],['african','African Kitchen'],['eatery','Eatery'],['appointment','Book an appointment']];
const here=location.pathname.split('/').pop().replace('.html','')||'index';
if(here!='admin'){document.body.insertAdjacentHTML('afterbegin',`<div class=top><span>Fresh bread · African dishes · Hot meals, ordered online</span><span><a href="tel:+2348120254775">${CFG.phone}</a> · <a href="mailto:${CFG.email}">${CFG.email}</a></span></div><header><a class=logo href=index.html>Pleasant<span>360</span></a><nav id=main-nav>${pages.map(p=>`<a href=${p[0]}.html class="${here==p[0]?'on':''}">${p[1]}</a>`).join('')}</nav><div class=header-actions><a class=cb href=cart.html>Cart <b id=cn>0</b></a><button class=menu-toggle type=button aria-label="Open navigation menu" aria-expanded=false aria-controls=main-nav onclick="toggleNav(this)"><span></span><span></span><span></span></button></div></header>`);
document.body.insertAdjacentHTML('beforeend',`<footer><div class=fg><div><a class=logo href=index.html style="color:#fff;font-size:1.4rem">Pleasant<span>360</span> Limited</a><p style="margin-top:12px;max-width:320px">A bakery, African kitchen and eatery serving fresh food, made with care.</p></div><div><h4>Menu</h4><a href=bakery.html>Bakery</a><a href=african.html>African Kitchen</a><a href=eatery.html>Eatery</a></div><div><h4>Company</h4><a href=index.html#about>About us</a><a href=appointment.html>Book an appointment</a><a href=index.html#how>How to order</a><a href=cart.html>Your cart</a><a href=admin.html>Staff login</a></div><div><h4>Contact</h4><p>${CFG.location}</p><p>${CFG.expansion}</p><p><a href="tel:+2348120254775">${CFG.phone}</a></p><p><a href="https://wa.me/2348120254775" target=_blank rel="noopener noreferrer">WhatsApp us</a></p><p><a href="mailto:${CFG.email}">${CFG.email}</a></p><p>${CFG.hours}</p></div></div><p class=copy>© ${new Date().getFullYear()} Pleasant 360 Limited. All rights reserved.</p></footer>`)}
else document.body.insertAdjacentHTML('afterbegin',`<header><a class=logo href=index.html>Pleasant<span>360</span> Admin</a><nav><a href=index.html>View website</a></nav></header>`);
badge();
function toggleNav(button){const header=button.closest('header'),expanded=button.getAttribute('aria-expanded')==='true';button.setAttribute('aria-expanded',String(!expanded));button.setAttribute('aria-label',expanded?'Open navigation menu':'Close navigation menu');header.classList.toggle('nav-open',!expanded)}
function initScrollReveal(){if(!('IntersectionObserver'in window)||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;const targets=document.querySelectorAll('body > section, body > .phead');if(!targets.length)return;const observer=new IntersectionObserver((entries,observer)=>{entries.forEach(entry=>{if(entry.isIntersecting){entry.target.classList.add('is-visible');observer.unobserve(entry.target)}})},{threshold:.12,rootMargin:'0px 0px -24px'});targets.forEach((target,index)=>{target.classList.add('scroll-reveal');target.style.setProperty('--reveal-delay',`${(index%3)*80}ms`);observer.observe(target)})}
initScrollReveal();


// pk_live_9b8113a7d54efae144b00f773bb8ed131d976ecd