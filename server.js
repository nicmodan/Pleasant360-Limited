// Run: npm i && npm start   (Node 20.6+, MongoDB running or an Atlas URI in .env)
require('dotenv').config();
const cors = require('cors');
const express=require('express'),mongoose=require('mongoose'),jwt=require('jsonwebtoken'),cloudinary=require('cloudinary').v2;
const E=process.env,app=express();app.use(cors());app.use(express.json({limit:'8mb'}));app.use(express.static(__dirname));
cloudinary.config({cloud_name:E.CLOUDINARY_CLOUD_NAME,api_key:E.CLOUDINARY_API_KEY,api_secret:E.CLOUDINARY_API_SECRET});
const{Schema}=mongoose,T={timestamps:true};
const Product=mongoose.model('Product',new Schema({name:String,cat:{type:String,enum:['bakery','african','eatery']},price:Number,emoji:String,image:String,desc:String,status:{type:String,enum:['ready','instock','out'],default:'instock'}},T));
const Order=mongoose.model('Order',new Schema({ref:{type:String,unique:true},name:String,email:String,phone:String,fulfillment:{type:String,enum:['delivery','pickup'],default:'delivery'},address:String,items:[{name:String,qty:Number,price:Number}],total:Number,status:{type:String,default:'Pending Payment'},paid:{type:Boolean,default:false}},T));
const Appointment=mongoose.model('Appointment',new Schema({name:{type:String,required:true},email:{type:String,required:true},phone:{type:String,required:true},purpose:{type:String,required:true,enum:['Catering consultation','Corporate catering','Event catering','Other']},appointmentAt:{type:Date,required:true},timeZone:{type:String,required:true},message:{type:String,default:''},status:{type:String,enum:['New','Confirmed','Completed','Cancelled'],default:'New'}},T));
const Withdrawal=mongoose.model('Withdrawal',new Schema({amount:Number,bank_code:String,account_number:String,account_name:String,status:{type:String,default:'Pending'}},T));
const Subscriber=mongoose.model('Subscriber',new Schema({email:{type:String,unique:true,lowercase:true,trim:true}},T));
const w=f=>(q,s)=>f(q,s).catch(e=>s.status(500).json({error:e.message}));
const auth=(q,s,n)=>{try{jwt.verify((q.headers.authorization||'').slice(7),E.JWT_SECRET);n()}catch{s.status(401).json({error:'Unauthorized'})}};
const paystack=(p,o={})=>fetch('https://api.paystack.co'+p,{...o,headers:{Authorization:'Bearer '+E.PAYSTACK_SECRET,'Content-Type':'application/json'}}).then(r=>r.json());
const resolveBankAccount=(accountNumber,bankCode)=>paystack('/bank/resolve?account_number='+encodeURIComponent(accountNumber)+'&bank_code='+encodeURIComponent(bankCode));
const mail=async(to,subject,html)=>{if(!E.RESEND_API_KEY||!E.MAIL_FROM||!to){console.error('Email delivery skipped: RESEND_API_KEY, MAIL_FROM, and recipient are required');return false}try{const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+E.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:E.MAIL_FROM,to,subject,html})}),d=await r.json().catch(()=>({}));if(!r.ok||!d.id){console.error('Email delivery failed:',r.status,d.message||'Resend returned no email ID');return false}return true}catch(e){console.error('Email delivery failed:',e.message);return false}};
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sum=async(M,m)=>((await M.aggregate([{$match:m},{$group:{_id:0,t:{$sum:m.paid?'$total':'$amount'}}}]))[0]||{}).t||0;
const balance=async()=>(await sum(Order,{paid:true}))-(await sum(Withdrawal,{status:{$ne:'Failed'}}));

// ---- public
app.get('/api/products',w(async(q,s)=>s.json(await Product.find({status:{$ne:'out'}}).sort('cat name'))));
app.post('/api/orders',w(async(q,s)=>{const reference=String(q.body.reference||'').trim(),c=q.body.customer,items=q.body.items;
 if(!/^P360-[a-zA-Z0-9-]{1,50}$/.test(reference))return s.status(400).json({error:'Invalid order reference'});
 if(await Order.exists({ref:reference}))return s.status(409).json({error:'Order already recorded'});
 if(!c||!['delivery','pickup'].includes(c.fulfillment))return s.status(400).json({error:'Choose delivery or pickup'});
 const name=String(c.name||'').trim(),email=String(c.email||'').trim().toLowerCase(),phone=String(c.phone||'').trim(),address=String(c.address||'').trim();
 if(!name||name.length>120||! /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||email.length>254||!phone||phone.length>40)return s.status(400).json({error:'Enter a valid name, email address, and phone number'});
 if(c.fulfillment==='delivery'&&!address)return s.status(400).json({error:'Delivery address is required'});
 if(!Array.isArray(items)||!items.length||items.some(i=>!i||!mongoose.isValidObjectId(i.id)||!Number.isSafeInteger(Number(i.qty))||Number(i.qty)<1))return s.status(400).json({error:'Choose valid items and quantities'});
 const ps=await Product.find({_id:{$in:items.map(i=>i.id)},status:{$ne:'out'}});
 if(ps.length!==new Set(items.map(i=>String(i.id))).size)return s.status(400).json({error:'One or more items are no longer available'});
 const lines=items.map(i=>{const p=ps.find(x=>x.id==i.id);return{name:p.name,price:p.price,qty:Number(i.qty)}});
 const total=lines.reduce((a,l)=>a+l.price*l.qty,0);
 const o=await Order.create({ref:reference,name,email,phone,fulfillment:c.fulfillment,address:c.fulfillment==='delivery'?address:undefined,items:lines,total,status:'Pending Payment',paid:false});
 const rows=lines.map(i=>`<li>${i.qty} x ${escapeHtml(i.name)}</li>`).join('');
 const safeName=escapeHtml(name),safePhone=escapeHtml(phone),safeAddress=escapeHtml(address);
 const fulfillment=c.fulfillment==='pickup'?'<p><b>Pickup order:</b> We will confirm when it is ready for collection.</p>':`<p><b>Delivery to:</b> ${safeAddress}</p>`;
 const transfer='<p><b>Transfer to:</b> Moniepoint · Pleasant 360 Limited · 5850289770</p>';
 const notifications=await Promise.all([mail(email,'Your Pleasant 360 order '+reference,`<h2>Thank you, ${safeName}!</h2><p>We received your order for ₦${total.toLocaleString()}. Payment is pending until your transfer is confirmed.</p>${transfer}<ul>${rows}</ul>${fulfillment}`),mail(E.ADMIN_EMAIL,'New order awaiting transfer '+reference,`<p>${safeName} · ${safePhone}</p><p>${c.fulfillment==='pickup'?'Pickup':'Delivery'}</p><ul>${rows}</ul><p>Total ₦${total.toLocaleString()} · Payment pending</p>${transfer}${c.fulfillment==='delivery'?`<p>Address: ${safeAddress}</p>`:''}`)]);
 s.status(201).json({ok:true,ref:o.ref,total:o.total,items:o.items,notificationsSent:notifications.every(Boolean)})}));

app.post('/api/subscribe',w(async(q,s)=>{const email=String(q.body.email||'').trim().toLowerCase();
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return s.status(400).json({error:'Enter a valid email address'});
 if(await Subscriber.exists({email}))return s.json({message:'You are already subscribed. Thank you!'});
 await Subscriber.create({email});
 const emailSent=await mail(email,'Welcome to Pleasant 360','<h2>Thank you for subscribing!</h2><p>You will be the first to hear about new dishes, fresh bakes and special offers from Pleasant 360 Limited.</p>');
 s.json({message:emailSent?'Subscribed! Check your inbox for a welcome email.':'Subscription saved, but the welcome email could not be sent. Please contact us.'})}));

app.post('/api/appointments',w(async(q,s)=>{const{name,email,phone,purpose,appointmentAt,timeZone,message=''}=q.body;
 const cleanName=String(name||'').trim(),cleanEmail=String(email||'').trim().toLowerCase(),cleanPhone=String(phone||'').trim(),cleanMessage=String(message||'').trim(),date=new Date(appointmentAt);
 if(!cleanName||cleanName.length>120||! /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)||cleanEmail.length>254||!cleanPhone||cleanPhone.length>40)return s.status(400).json({error:'Enter a valid name, email address, and phone number'});
 if(!['Catering consultation','Corporate catering','Event catering','Other'].includes(purpose))return s.status(400).json({error:'Choose a valid appointment type'});
 if(Number.isNaN(date.getTime())||date<=new Date())return s.status(400).json({error:'Choose a future appointment date and time'});
 if(typeof timeZone!=='string'||timeZone.length>100)return s.status(400).json({error:'A valid time zone is required'});
 try{new Intl.DateTimeFormat('en-NG',{timeZone}).format(date)}catch{return s.status(400).json({error:'A valid time zone is required'})}
 if(cleanMessage.length>2000)return s.status(400).json({error:'Appointment details must be 2000 characters or fewer'});
 const appointment=await Appointment.create({name:cleanName,email:cleanEmail,phone:cleanPhone,purpose,appointmentAt:date,timeZone,message:cleanMessage});
 const when=new Intl.DateTimeFormat('en-NG',{dateStyle:'full',timeStyle:'short',timeZone}).format(date);
 const safeName=escapeHtml(cleanName),safeEmail=escapeHtml(cleanEmail),safePhone=escapeHtml(cleanPhone),safePurpose=escapeHtml(purpose),safeMessage=escapeHtml(cleanMessage).replace(/\n/g,'<br>');
 const details=`<p><b>Appointment:</b> ${safePurpose}</p><p><b>Date and time:</b> ${escapeHtml(when)}</p><p><b>Contact:</b> ${safeName} · ${safePhone} · ${safeEmail}</p>${safeMessage?`<p><b>Details:</b><br>${safeMessage}</p>`:''}`;
 const notifications=await Promise.all([mail(cleanEmail,'Your Pleasant 360 appointment request',`<h2>Thank you, ${safeName}!</h2><p>Your appointment request has been received.</p>${details}<p>Our team will follow up to confirm the arrangements.</p>`),mail(E.ADMIN_EMAIL,'New Pleasant 360 appointment request',`<h2>New appointment request</h2>${details}`)]);
 s.status(201).json({appointment,notificationsSent:notifications.every(Boolean)});
}));

// ---- admin
app.post('/api/admin/login',(q,s)=>q.body.password===E.ADMIN_PASSWORD?s.json({token:jwt.sign({a:1},E.JWT_SECRET,{expiresIn:'8h'})}):s.status(401).json({error:'Wrong password'}));
app.use('/api/admin',auth);
app.post('/api/admin/upload',w(async(q,s)=>{const img=q.body.image;if(typeof img!=='string'||!img.startsWith('data:image/'))return s.status(400).json({error:'Choose an image file'});
 const r=await cloudinary.uploader.upload(img,{folder:'pleasant360',transformation:[{width:1000,height:800,crop:'fill',quality:'auto',fetch_format:'auto'}]});s.json({url:r.secure_url})}));
app.get('/api/admin/subscribers',w(async(q,s)=>s.json(await Subscriber.find().sort('-createdAt'))));
app.get('/api/admin/products',w(async(q,s)=>s.json(await Product.find().sort('cat name'))));
app.post('/api/admin/products',w(async(q,s)=>s.json(await Product.create(q.body))));
app.patch('/api/admin/products/:id',w(async(q,s)=>s.json(await Product.findByIdAndUpdate(q.params.id,q.body,{new:true,runValidators:true}))));
app.delete('/api/admin/products/:id',w(async(q,s)=>{await Product.findByIdAndDelete(q.params.id);s.json({ok:true})}));
app.get('/api/admin/orders',w(async(q,s)=>s.json(await Order.find().sort('-createdAt'))));
app.patch('/api/admin/orders/:id',w(async(q,s)=>{const update={};if(q.body.status!==undefined){if(!['Pending Payment','New','Preparing','Ready for pickup','Collected','Out for delivery','Delivered'].includes(q.body.status))return s.status(400).json({error:'Choose a valid order status'});update.status=q.body.status}if(q.body.paid!==undefined){if(typeof q.body.paid!=='boolean')return s.status(400).json({error:'Payment confirmation must be true or false'});update.paid=q.body.paid}if(!Object.keys(update).length)return s.status(400).json({error:'No order updates provided'});const order=await Order.findByIdAndUpdate(q.params.id,update,{new:true,runValidators:true});if(!order)return s.status(404).json({error:'Order not found'});s.json(order)}));
app.get('/api/admin/appointments',w(async(q,s)=>s.json(await Appointment.find().sort('-appointmentAt'))));
app.patch('/api/admin/appointments/:id',w(async(q,s)=>s.json(await Appointment.findByIdAndUpdate(q.params.id,{status:q.body.status},{new:true,runValidators:true}))));
app.get('/api/admin/wallet',w(async(q,s)=>s.json({balance:await balance(),withdrawals:await Withdrawal.find().sort('-createdAt')})));
app.post('/api/admin/resolve-account',w(async(q,s)=>{const account_number=String(q.body.account_number||'').trim(),bank_code=String(q.body.bank_code||'').trim();
 if(!/^\d{10}$/.test(account_number)||!/^[a-zA-Z0-9-]{1,20}$/.test(bank_code))return s.status(400).json({error:'Enter a valid 10-digit account number and bank.'});
 if(!E.PAYSTACK_SECRET)return s.status(503).json({error:'Paystack is not configured.'});
 const resolved=await resolveBankAccount(account_number,bank_code);
 if(resolved.status!==true||!resolved.data?.account_name)return s.status(400).json({error:resolved.message||'Paystack could not verify this bank account.'});
 s.json({status:true,account:{account_number:String(resolved.data.account_number||account_number),account_name:String(resolved.data.account_name).trim()}});
}));
app.post('/api/admin/withdraw',w(async(q,s)=>{const{amount,bank_code,account_number,account_name}=q.body;
 const accountNumber=String(account_number||'').trim(),bankCode=String(bank_code||'').trim();
 if(!(amount>0))return s.status(400).json({error:'Enter a valid withdrawal amount greater than zero.'});
 if(!/^\d{10}$/.test(accountNumber)||!/^[a-zA-Z0-9-]{1,20}$/.test(bankCode))return s.status(400).json({error:'Enter a valid 10-digit account number and bank.'});
 if(!E.PAYSTACK_SECRET)return s.status(503).json({error:'Paystack is not configured.'});
 const resolved=await resolveBankAccount(accountNumber,bankCode);
 if(resolved.status!==true||!resolved.data?.account_name)return s.status(400).json({error:resolved.message||'Paystack could not verify this bank account.'});
 const verifiedName=String(resolved.data.account_name).trim();
 if(String(account_name||'').trim().toLowerCase()!==verifiedName.toLowerCase())return s.status(409).json({error:'Account details changed. Verify the account again before withdrawing.'});
 if(amount>await balance())return s.status(400).json({error:'Amount exceeds balance'});
 const wd=await Withdrawal.create({amount,bank_code:bankCode,account_number:accountNumber,account_name:verifiedName});
 try{const r=await paystack('/transferrecipient',{method:'POST',body:JSON.stringify({type:'nuban',name:verifiedName,account_number:accountNumber,bank_code:bankCode,currency:'NGN'})});
  const t=r.status&&await paystack('/transfer',{method:'POST',body:JSON.stringify({source:'balance',amount:amount*100,recipient:r.data.recipient_code,reason:'Pleasant 360 revenue withdrawal'})});
  wd.status=t&&t.status?'Sent':'Failed'}catch{wd.status='Failed'}
 await wd.save();wd.status==='Failed'?s.status(400).json({error:'Transfer failed'}):s.json(wd)}));

const seed=[['Butter Bread','bakery',1500,'🍞','Soft, golden loaf baked fresh every morning.','ready'],['Sweet Milk Bread','bakery',1200,'🥖','Lightly sweet and perfect with tea.','ready'],['Chocolate Cake','bakery',8000,'🎂','Rich layered cake for birthdays and treats.','instock'],['Meat Pie','bakery',800,'🥧','Flaky pastry packed with spiced beef.','ready'],['Doughnuts (6)','bakery',1800,'🍩','Fluffy rings with sugar glaze.','instock'],['Chin Chin','bakery',1500,'🍪','Crunchy fried dough bites, bagged.','instock'],['Jollof Rice','african',2500,'🍛','Smoky party jollof with fried plantain.','ready'],['Egusi and Pounded Yam','african',3500,'🍲','Melon-seed soup with assorted meat.','instock'],['Suya','african',2000,'🍢','Peppery grilled beef skewers with onions.','ready'],['Pepper Soup','african',3000,'🥘','Hot goat meat broth with local spices.','instock'],['Amala and Ewedu','african',3000,'🥣','Yam-flour swallow, ewedu and gbegiri.','instock'],['Puff Puff (10)','african',1000,'🧆','Pillowy deep-fried dough balls.','ready'],['Chicken Shawarma','eatery',2500,'🌯','Grilled chicken, slaw and garlic sauce.','ready'],['Beef Burger','eatery',3000,'🍔','Double patty, cheese, house sauce.','instock'],['Grilled Fish','eatery',4500,'🐟','Whole tilapia with pepper sauce.','instock'],['Smoothie','eatery',1500,'🥤','Pineapple, banana or watermelon.','ready']].map(a=>({name:a[0],cat:a[1],price:a[2],emoji:a[3],desc:a[4],status:a[5]}));
mongoose.connect(E.MONGODB_URI).then(async()=>{if(!await Product.estimatedDocumentCount())await Product.insertMany(seed);const port=Number(E.PORT)||3000;app.listen(port,()=>console.log('Pleasant 360 listening on port '+port))}).catch(e=>{console.error('MongoDB connection failed:',e.message);process.exit(1)});
