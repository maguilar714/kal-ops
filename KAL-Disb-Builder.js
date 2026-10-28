/* KAL Disbursement Builder — bookmarklet payload. v1.8-pilot (2026-10-22: KAL logo in header)
   Source of truth: OneDrive/Documents/Claude Skills/CONTEXT/Tools/KAL Skill Builder/KAL-Disb-Builder.js
   Served from: https://maguilar714.github.io/kal-ops/KAL-Disb-Builder.js
   Design decisions and reasoning: KAL-Disb-Builder-BUILD-LOG.md (same folder).
   Read-only: GET requests to CasePeer only. Contains no secrets and no client data. */
/* ===== DOCX GENERATOR (no external libraries) =====
   Builds a minimal .docx (Office Open XML) and zips it with a tiny
   "stored" (uncompressed) zip writer. Word opens stored zips fine.
   Why no library: CasePeer pages may block outside scripts, and the
   firm's existing tools avoid dependencies (see build log D15). */
var KDOCX = (function(){
  // ---- CRC32 + stored ZIP ----
  var CRC = (function(){ var t=[],c; for(var n=0;n<256;n++){c=n;for(var k=0;k<8;k++)c=(c&1)?(0xEDB88320^(c>>>1)):(c>>>1);t[n]=c>>>0;} return t; })();
  function crc32(b){ var c=0xFFFFFFFF; for(var i=0;i<b.length;i++) c=CRC[(c^b[i])&0xFF]^(c>>>8); return (c^0xFFFFFFFF)>>>0; }
  function utf8(s){ return new TextEncoder().encode(s); }
  function zip(files){ // files: [{name, data:string}]
    var parts=[], central=[], offset=0;
    files.forEach(function(f){
      var name=utf8(f.name), data=utf8(f.data), crc=crc32(data);
      var h=new DataView(new ArrayBuffer(30));
      h.setUint32(0,0x04034b50,true); h.setUint16(4,20,true); h.setUint16(6,0x0800,true); h.setUint16(8,0,true);
      h.setUint16(10,0,true); h.setUint16(12,0x21,true); h.setUint32(14,crc,true);
      h.setUint32(18,data.length,true); h.setUint32(22,data.length,true); h.setUint16(26,name.length,true); h.setUint16(28,0,true);
      parts.push(new Uint8Array(h.buffer),name,data);
      var c=new DataView(new ArrayBuffer(46));
      c.setUint32(0,0x02014b50,true); c.setUint16(4,20,true); c.setUint16(6,20,true); c.setUint16(8,0x0800,true); c.setUint16(10,0,true);
      c.setUint16(12,0,true); c.setUint16(14,0x21,true); c.setUint32(16,crc,true); c.setUint32(20,data.length,true); c.setUint32(24,data.length,true);
      c.setUint16(28,name.length,true); c.setUint16(30,0,true); c.setUint16(32,0,true); c.setUint16(34,0,true); c.setUint16(36,0,true);
      c.setUint32(38,0,true); c.setUint32(42,offset,true);
      central.push(new Uint8Array(c.buffer),name);
      offset+=30+name.length+data.length;
    });
    var csize=central.reduce(function(s,a){return s+a.length;},0);
    var e=new DataView(new ArrayBuffer(22));
    e.setUint32(0,0x06054b50,true); e.setUint16(8,files.length,true); e.setUint16(10,files.length,true);
    e.setUint32(12,csize,true); e.setUint32(16,offset,true);
    var all=parts.concat(central,[new Uint8Array(e.buffer)]);
    var total=all.reduce(function(s,a){return s+a.length;},0), out=new Uint8Array(total), p=0;
    all.forEach(function(a){out.set(a,p);p+=a.length;});
    return out;
  }

  // ---- XML helpers ----
  function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function run(text,o){ o=o||{}; var rp='';
    if(o.b) rp+='<w:b/>'; if(o.u) rp+='<w:u w:val="single"/>';
    var parts=String(text).split('\t'), x='';
    parts.forEach(function(t,i){ if(i) x+='<w:tab/>'; x+='<w:t xml:space="preserve">'+esc(t)+'</w:t>'; });
    return '<w:r>'+(rp?'<w:rPr>'+rp+'</w:rPr>':'')+x+'</w:r>'; }
  function para(runs,o){ o=o||{}; var pp='';
    if(o.align) pp+='<w:jc w:val="'+o.align+'"/>';
    pp+='<w:spacing w:before="'+(o.before||0)+'" w:after="'+(o.after==null?0:o.after)+'"/>';
    if(o.indent) pp+='<w:ind w:left="'+o.indent+'"'+(o.hanging?' w:hanging="'+o.hanging+'"':'')+'/>';
    if(o.tabs) pp+='<w:tabs>'+o.tabs.map(function(t){return '<w:tab w:val="left" w:pos="'+t+'"/>';}).join('')+'</w:tabs>';
    var body=Array.isArray(runs)?runs.join(''):String(runs==null?'':runs); if(body && body.indexOf('<w:r')!==0) body=run(body);
    return '<w:p><w:pPr>'+pp+'</w:pPr>'+body+'</w:p>'; }
  function cell(paras,w,noTop,noBot){ var bd=(noTop?'<w:top w:val="nil"/>':'')+(noBot?'<w:bottom w:val="nil"/>':'');
    return '<w:tc><w:tcPr><w:tcW w:w="'+w+'" w:type="dxa"/>'+(bd?'<w:tcBorders>'+bd+'</w:tcBorders>':'')+'</w:tcPr>'+(paras.length?paras.join(''):para(''))+'</w:tc>'; }
  function row(l,r,noTop,noBot){ return '<w:tr><w:trPr><w:cantSplit/></w:trPr>'+cell(l,4315,noTop,noBot)+cell(r,4315,noTop,noBot)+'</w:tr>'; }

  var TXT = {
    es: { title:'AUTORIZACIÓN DE DISTRIBUCIÓN Y PAGO FINAL', client:'NOMBRE DEL CLIENTE:', dol:'FECHA DE INCIDENTE:',
      gross:'MONTO TOTAL RECUPERADO:', fee:'HONORARIOS DE ABOGADO:', feeStd:'HONORARIOS DE ABOGADO (1/3):',
      kal:'KAL LAW, APC', prior:'Abogado anterior', costs:'GASTOS ADELANTADOS:', meds:'SALDOS MÉDICOS:',
      misc:'OTROS GRAVÁMENES:', adv:'ADELANTOS DE ACUERDO:', trust:'RETENIDO EN FIDEICOMISO:',
      total:'TOTAL:', net:'TOTAL PAGADO AL CLIENTE:', none:'N/A',
      reduced:function(a,o){return a+' (Reducido desde '+o+')';}, hiPaid:function(o){return 'Pagado por seguro médico (Originalmente '+o+')';},
      p1:'Este documento refleja el pago final de su caso. Al firmar abajo, confirma que está de acuerdo y autoriza a KAL LAW, APC a hacer los pagos correspondientes.',
      p2:'Responsabilidad por Saldos Pendientes: Todas las cuentas médicas y costos conocidos se han incluido en este pago final. Si después surgiera alguna factura o reclamación no proporcionada previamente a KAL LAW, APC, seguirá bajo su responsabilidad.',
      p2lead:null, date:'Fecha', pend:' (pendiente)',
      hhaLead:'Acuerdo de Exención de Responsabilidad (Hold Harmless Agreement) – Facturas Médicas Pendientes: ',
      hha1:'KAL LAW, APC no pagará de su acuerdo a los proveedores de la lista. Usted es responsable de pagarles.',
      hha2:'Si alguno de estos proveedores le pide el pago a KAL LAW, APC, usted se encargará de pagarlo. Al firmar abajo, usted acepta este Acuerdo de Exención de Responsabilidad. KAL LAW, APC no es responsable por estas facturas.' },
    en: { title:'SETTLEMENT DISBURSEMENT AUTHORIZATION', client:'CLIENT NAME:', dol:'DATE OF LOSS:',
      gross:'TOTAL AMOUNT RECOVERED:', fee:'ATTORNEY FEE:', feeStd:'ATTORNEY FEE (1/3):',
      kal:'KAL LAW, APC', prior:'Prior attorney', costs:'COSTS ADVANCED BY ATTORNEY:', meds:'LIENS (DEDUCTIONS):',
      misc:'OTHER LIENS:', adv:'SETTLEMENT ADVANCES:', trust:'HELD IN TRUST:',
      total:'TOTAL:', net:'TOTAL PAID TO CLIENT:', none:'N/A',
      reduced:function(a,o){return a+' (Reduced from '+o+')';}, hiPaid:function(o){return 'Paid by health insurance (Originally '+o+')';},
      p1:'This document represents the full and final disbursement of settlement funds related to your case. By signing below, you approve and authorize KAL LAW, APC to distribute the settlement funds as outlined above.',
      p2:'To the best of our knowledge, all known medical bills and costs have been included in this disbursement after a diligent review.  If any additional bills or claims appear later that were not previously provided to KAL LAW, APC, those would remain your responsibility.',
      p2lead:'Responsibility for Outstanding Balances: ', date:'Date', pend:' (pending)',
      hhaLead:'Hold Harmless Agreement – Unpaid Medical Bills: ',
      hha1:'KAL LAW, APC will not pay the providers listed below from your settlement. You are responsible for paying them.',
      hha2:'If any of these providers asks KAL LAW, APC for payment, you agree to take care of it. By signing below, you agree to this Hold Harmless Agreement. KAL LAW, APC is not responsible for these bills.' }
  };
  var LETTERS='abcdefghijklmnopqrstuvwxyz';
  function money(n){ return '$'+Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }

  // d = disbursement lines computed by the checker (see buildDisbursement in main file)
  function documentXml(d, lang, o){
    o=o||{}; var T=TXT[lang], b=[];
    var draft=!!o.draft;
    if(draft){ // D34: draft banner; signature lines removed so a draft can't be signed by mistake
      d=Object.assign({},d,{meds:d.medsDraft||d.meds, medsTotal:d.medsDraftTotal!=null?d.medsDraftTotal:d.medsTotal, medsOriginal:d.medsDraftOriginal!=null?d.medsDraftOriginal:d.medsOriginal, net:d.netDraft!=null?d.netDraft:d.net});
      b.push(para(run('BORRADOR / DRAFT – NOT FOR SIGNATURE',{b:1}),{align:'center',after:120}));
    }
    b.push(para(run(T.title,{b:1,u:1}),{align:'center',after:240}));
    var rows=[];
    rows.push(row([para(T.client)],[para(d.clientName)]));
    rows.push(row([para(T.dol)],[para(d.dol)]));
    rows.push(row([para(T.gross)],[para(money(d.gross))]));
    // Fee (with prior-attorney split if any — see D11)
    var feeL=[para(d.feeReduced?T.fee:T.feeStd)], feeR=[para(money(d.feeTotal))];
    if(d.priorAtty && d.priorAtty.length){
      feeL.push(para('    '+T.kal)); feeR.push(para(money(d.feeKal)));
      d.priorAtty.forEach(function(p){ feeL.push(para('    '+T.prior+' ('+p.payee+')')); feeR.push(para(money(p.amount))); });
    }
    rows.push(row(feeL,feeR));
    function listRow(label, items, fmt, total){
      // One table row per item (borders between them hidden) so a long payee
      // name that wraps never pushes amounts out of line with their names.
      if(!items.length) return row([para(label)],[para(T.none)]);
      var out=[row([para(label)],[para('')],false,true)];
      items.forEach(function(it,i){ out.push(row([para(LETTERS[i%26]+'.\t'+it.payee,{indent:720,hanging:360})],[para(fmt(it))],true,true)); });
      out.push(row([para(T.total,{before:120})],[para(total,{before:120})],true,false));
      return out.join('');
    }
    rows.push(listRow(T.costs, d.costs, function(c){return money(c.amount);}, money(d.costsTotal)));
    var medFmt=function(m){
      if(m.pending) return money(m.amount)+T.pend;
      if(m.hiPaidOnly) return T.hiPaid(money(m.original));
      if(m.original>m.amount+0.004) return T.reduced(money(m.amount), money(m.original));
      return money(m.amount); };
    rows.push(listRow(T.meds, d.meds, medFmt,
      d.medsOriginal>d.medsTotal+0.004 ? T.reduced(money(d.medsTotal),money(d.medsOriginal)) : money(d.medsTotal)));
    if(d.misc.length) rows.push(listRow(T.misc, d.misc, function(c){return money(c.amount);}, money(d.miscTotal)));
    if(d.advances.length) rows.push(listRow(T.adv, d.advances, function(c){return money(c.amount);}, money(d.advTotal)));
    if(d.trust.length) rows.push(listRow(T.trust, d.trust, function(c){return money(c.amount);}, money(d.trustTotal)));
    rows.push(row([para(run(T.net,{b:1}))],[para(run(money(d.net),{b:1}))]));
    var border='<w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/>';
    b.push('<w:tbl><w:tblPr><w:tblW w:w="8630" w:type="dxa"/><w:tblBorders>'+border+'</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="4315"/><w:gridCol w:w="4315"/></w:tblGrid>'+rows.join('')+'</w:tbl>');
    b.push(para('',{after:120}));
    b.push(para(run(T.p1),{align:'both',after:240}));
    b.push(para((T.p2lead?run(T.p2lead,{b:1}):'')+run(T.p2),{align:'both',after:240}));
    // Hold Harmless Agreement (D29): wording approved by Moises 2026-09-30.
    if(d.hha && d.hha.length){
      b.push(para(run(T.hhaLead,{b:1})+run(T.hha1),{align:'both',after:120}));
      d.hha.forEach(function(x,i){ b.push(para(run(LETTERS[i%26]+'.\t'+x.payee+' — '+money(x.amount)),{indent:720,hanging:360,after:0})); });
      b.push(para(run(T.hha2),{align:'both',before:120,after:240}));
    }
    (d.extraParas||[]).forEach(function(p){ b.push(para(run(p),{align:'both',after:240})); });
    if(draft){
      b.push(para(run('Open items / Pendientes:',{b:1}),{before:240}));
      (o.openItems||[]).forEach(function(t){ b.push(para(run('• '+t),{indent:360})); });
    } else {
      b.push(para('',{before:480}));
      b.push(para(run('__________________________\t__________________________'),{tabs:[4680]}));
      b.push(para(run(T.date+'\t'+d.clientName),{tabs:[4680]}));
    }
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+b.join('')+
      '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="720" w:right="1800" w:bottom="1440" w:left="1800" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>';
  }
  var STYLES='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>';
  function build(d, lang, o){
    return zip([
      {name:'[Content_Types].xml', data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'},
      {name:'_rels/.rels', data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'},
      {name:'word/_rels/document.xml.rels', data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'},
      {name:'word/document.xml', data:documentXml(d,lang,o)},
      {name:'word/styles.xml', data:STYLES}
    ]);
  }
  return { build:build, money:money, documentXml:documentXml };
})();
/* ===== READER + CHECKS =====
   Reads one CasePeer case (header, Settlement, Treatment JSON, Costs,
   Documents) using the user's own CasePeer session, then runs the checks.
   Read-only: only GET requests. Never reads the SSN field in the header. */
var KCORE = (function(){
  var APPROVERS_FEE = ['Mark Thiry','Moises Aguilar','Kevin Kunde'];                                   // D9
  var APPROVERS_ATTY = ['Mark Thiry','Moises Aguilar','Kevin Kunde','Kausar Sarwari','Bianca Salcedo']; // D10

  function T(s){ return String(s==null?'':s).replace(/ /g,' ').replace(/\s+/g,' ').trim(); }
  function num(s){ if(s==null) return null; var m=String(s).replace(/,/g,'').match(/-?\d+(\.\d+)?/); return m?parseFloat(m[0]):null; }
  function r2(n){ return Math.round((n+Number.EPSILON)*100)/100; }
  function eq(a,b){ return Math.abs((a||0)-(b||0))<0.005; }
  function money(n){ return '$'+Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
  function get(url){ return fetch(url,{credentials:'include'}).then(function(r){
    if(/\/login\//.test(r.url)) throw new Error('CasePeer session expired — log in again, then re-run.');
    if(!r.ok) throw new Error('Could not load '+url+' ('+r.status+')'); return r.text(); }); }
  function getJSON(url){ return get(url).then(function(t){ return JSON.parse(t); }); }
  function parse(h){ return new DOMParser().parseFromString(h,'text/html'); }
  function norm(s){ return T(s).toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\b(inc|llc|md|m d|dc|pc|apc|corp|group|medical|center|the)\b/g,' ').replace(/\s+/g,' ').trim(); }

  // ---------- table helpers ----------
  function rowsOf(doc,id){ var t=doc.getElementById(id); if(!t) return null;
    return Array.prototype.slice.call(t.querySelectorAll('tbody tr')).map(function(tr){
      var cells=Array.prototype.slice.call(tr.cells).map(function(td){return T(td.textContent);});
      var opts=cells[cells.length-1]||'';
      var hid=tr.querySelector('input[type=hidden][name$="-id"]');
      var hiA=tr.querySelector('a[href*="accept-unaccept-health-insurance/"]'); var hiId=hiA?((hiA.getAttribute('href').match(/health-insurance\/(\d+)/)||[])[1]||null):null;
      return { cells:cells, hiId:hiId, accepted:/\bUnaccept\b/.test(opts), notAccepted:/(^|\s)Accept(\s|$)/.test(opts) && !/\bUnaccept\b/.test(opts), lienId: hid?hid.value:null };
    }); }
  // Amount cell looks like "- $ 2,248.92" or "- $" (blank)
  function amt(s){ var v=num(String(s).replace(/^-\s*\$?/,'')); return v==null?null:Math.abs(v); }

  // ---------- readers ----------
  function readHeader(doc){
    var hdr=doc.getElementById('client-info-header'); if(!hdr) throw new Error('This page does not look like a CasePeer case.');
    var title=T((hdr.querySelector('.panel-title')||{}).textContent);
    var m=title.match(/^(.*?)\s*-\s*DOL\s*(\d{2}\/\d{2}\/\d{4})/);
    var info=hdr.querySelector('.panel-body span'); var infoTxt='';
    if(info){ var c=info.cloneNode(true); Array.prototype.forEach.call(c.querySelectorAll('input,.client-ssn'),function(e){e.remove();}); infoTxt=T(c.textContent); }
    var parts=infoTxt.split('|').map(T);
    var dob=(infoTxt.match(/\b(\d{2}\/\d{2}\/\d{4})\b/)||[])[1]||'';
    var age=num((infoTxt.match(/Age\s*(\d+)/)||[])[1]);
    var lang=parts.indexOf('Spanish')>=0?'es':'en';
    var flags=Array.prototype.map.call(hdr.querySelectorAll('.red'),function(e){return T(e.textContent);}).filter(Boolean);
    var lastFirst=m?T(m[1]):title; var nm=lastFirst.split(',');
    var clientName=nm.length>1?T(nm.slice(1).join(','))+' '+T(nm[0]):lastFirst;
    return { caseTitle:title, lastFirst:lastFirst, clientName:clientName, dol:m?m[2]:'', dob:dob, age:age, lang:lang, flags:flags };
  }
  function readSummary(doc){ var o={};
    Array.prototype.forEach.call(doc.querySelectorAll('.borderbox'),function(b){ var k=T((b.querySelector('strong')||{}).textContent).toLowerCase(); var v=num(T((b.querySelector('span')||{}).textContent).replace(/[^\d.,-]/g,' ')); if(k) o[k]=v; });
    return { projected:o['projected'], deposited:o['deposited'], liensCosts:o['liens & costs'], net:o['net to client'] }; }
  function sectionTotal(doc,label){ var r=null; Array.prototype.forEach.call(doc.querySelectorAll('.negotiationsitemrow'),function(row){
      var n=T((row.querySelector('.negotiationsitem')||{}).textContent); if(n.indexOf(label)===0){ var s=row.querySelectorAll('strong'); var v=amt(T(s[s.length-1].textContent)); r=v; } }); return r; }
  function readDemands(doc){
    var blocks=Array.prototype.filter.call(doc.querySelectorAll('div[class]'),function(d){return /Demands Summary/.test(d.className);});
    return blocks.map(function(b){
      var txt=T(b.textContent); var fl=txt.match(/Fee Logic\s*(.*?)\s*\|\s*Amount\s*(\S+)/);
      var tbl=b.parentElement.querySelector('table'); var offers=[];
      if(tbl) Array.prototype.forEach.call(tbl.querySelectorAll('tbody tr'),function(tr){
        var c=Array.prototype.map.call(tr.cells,function(td){return T(td.textContent);});
        offers.push({ date:c[0], note:c[1], status:c[2], amount:num(c[3]), accepted:/accepted/i.test(tr.getAttribute('data-name')||'')||/accepted|deposited/i.test(c[2]||'') }); });
      var acc=offers.filter(function(o){return o.accepted;});
      return { label:T(txt.split('Fee Logic')[0]), feeLogic:fl?T(fl[1]):'', feeAmount:fl?num(fl[2]):null, offers:offers, accepted:acc,
        amount:acc.length?acc[0].amount:null, deposited:acc.some(function(o){return /deposited/i.test(o.status);}), feesTaken:acc.some(function(o){return /fees taken/i.test(o.status);}) };
    }); }
  function readTreatment(html){
    var m=html.match(/window\.HEALTH_LIENS_DATA\s*=\s*JSON\.parse\("((?:[^"\\]|\\.)*)"\)/);
    if(!m) return null;
    try{ return JSON.parse(JSON.parse('"'+m[1]+'"')).map(function(x,i){ var d=(x.contact&&x.contact.details)||{};
      var lh=x.lien_holder; var lhName=lh?(typeof lh==='string'?lh:((lh.details&&(lh.details.company||lh.details.displayname))||lh.company||lh.displayname||'')):'';
      // Payee + mailing address for Kevin's email (D35): lien holder first, else provider; billing address first, else physical.
      // D36: the payment address comes ONLY from the contact's Billing tab. CasePeer copies the office address into "billing" when the
      // office address is tagged for billing too — that is a treatment address, not a payment address, so it is ignored.
      // D43: a lien holder does not treat patients, so its office address IS a payment address. For lien holders: Billing tab if
      // filled, else the office address. The D36 "billing equals office" rule applies to providers only.
      function fmt(x){ return { payee:T(x.payee), attn:T(x.location_name), address:T([x.street1,x.street2].filter(Boolean).join(', '))+', '+T(x.city+', '+x.state+' '+x.zipcode) }; }
      function addrOf(det,isLH){ var a=(det&&det.addresses)||{}, b=a.billing||{}, o=a.physical||{};
        if(isLH){ if(T(b.street1)) return fmt(b); if(T(o.street1)) return fmt(o); return { payee:'', address:'', attn:'' }; }
        var own=b.street1 && (!o.street1 || T(b.street1).toLowerCase()!==T(o.street1).toLowerCase() || T(b.payee)!==T(o.payee) || T(b.zipcode)!==T(o.zipcode));
        if(!own) return { payee:'', address:'', attn:'' };
        return fmt(b); }
      var lhDet=(lh&&typeof lh==='object')?(lh.details||lh):null; // D45: some payees are set up as providers but are not treatment locations (ROE). Their office address is the payment address.
      var officePay=/\br\.\s?o\.\s?e\b|^roe\b|roe consult/i.test(T(d.company||d.displayname||''));
      var pa=lhDet?addrOf(lhDet,true):addrOf(d,officePay);
      var payTo=pa.payee||(lhDet?T(lhDet.company||lhName):T(d.company||d.displayname||''));
      return { id:String(x.id), idx:i, provider:T(d.company||d.displayname||''), lienHolder:T(lhName), payTo:payTo, payAddress:pa.address, attn:pa.attn, acct:T(x.accountnumber), kind:x.kind, accepted:!!x.accepted, removed:!!x.removed,
        original:num(x.original_cost), final:num(x.final_cost), hiPaid:num(x.health_insurance_paid), stillOwed:num(x.still_owed),
        billing:x.billing_state, records:x.records_state }; }); }catch(e){ return null; } }
  // D37: Health Insurance tab — subrogation company, its address, and the file number (used as the memo number, e.g. DHCS account #).
  // Joined to the Settlement tab's health-insurance rows by the insurance id in their Accept link.
  function readHI(doc){ var out={};
    Array.prototype.forEach.call(doc.querySelectorAll('.panel.panel-inverse'),function(p){
      var a=p.querySelector('.panel-title a[href*="/to/insurance/"]'); if(!a) return; var id=(a.getAttribute('href').match(/insurance\/(\d+)/)||[])[1]; if(!id) return;
      function fields(body){ var f={}, key=null; if(!body) return f;
        (function walk(n){ Array.prototype.forEach.call(n.childNodes,function(c){
          if(c.nodeType===1 && c.tagName==='SPAN' && /\bclear\b/.test(c.className)){ key=T(c.textContent).toLowerCase(); if(!(key in f)) f[key]=[]; return; }
          if(c.nodeType===1 && c.tagName==='BR'){ if(key) f[key].push('|'); return; }
          if(c.nodeType===1 && c.children.length && c.tagName!=='A'){ walk(c); return; }
          if(key){ var t=T(c.textContent); if(t) f[key].push(t); } }); })(body);
        Object.keys(f).forEach(function(k){ f[k]=f[k].join(' ').split('|').map(T).filter(Boolean).join(', '); }); return f; }
      var bodies=p.querySelectorAll('.panel-body'); var ins=fields(bodies[0]), sub={};
      // subrogation block: first contact column only (company + its address), then the lien column
      if(bodies[1]){ var cols=bodies[1].querySelectorAll('.row > div'); if(cols[0]) sub=fields(cols[0]); var lc=fields(cols[cols.length-1]); sub.file=lc['file number']||''; }
      out[id]={ insurance:T(a.textContent).replace(/^insurance\s*\d+\s*-\s*/i,''), company:sub.company||'', address:sub.address||'', file:sub.file||'', insAddress:ins.address||'' };
    }); return out; }
  function readCosts(doc){ var out=[];
    Array.prototype.forEach.call(doc.querySelectorAll('table tbody tr'),function(tr){ if(tr.cells.length<9) return;
      var payee=T((tr.cells[1].querySelector('strong')||tr.cells[1]).textContent);
      out.push({ payee:payee, memo:T(tr.cells[2].textContent), invoice:T(tr.cells[3].textContent), requested:T(tr.cells[4].textContent), paid:T(tr.cells[5].textContent), paidBy:T(tr.cells[6].textContent), amount:amt(tr.cells[7].textContent)||0 }); });
    return out; }
  // D44: agreements live in a Settlement subfolder whose name has "lien", "agreement" or "reduction" (plus one level of provider subfolders). Loose files in Settlement are NOT read (Moises: agreements belong in their folder).
  // Only file NAMES are read, never contents.
  function readLienAgreements(caseId){
    var base='/api/v1/case/case-documents/'+caseId+'/?page_size=200';
    return getJSON(base).then(function(r){
      var s=(r.results||[]).find(function(x){return x.file_type==='Folder' && /^settlement$/i.test(T(x.docname));});
      if(!s) return {folder:false, files:[]};
      return getJSON(base+'&folder_id='+s.id).then(function(r2){
        var items=r2.results||[];
        var subs=items.filter(function(x){return x.file_type==='Folder' && /lien|agreement|reduction/i.test(x.docname);});
        // One more level: some negotiators keep a subfolder per provider. A file there is named "<subfolder> <file>"; an empty subfolder counts for nothing.
        function filesIn(id,prefix,depth){ return getJSON(base+'&folder_id='+id).then(function(r3){ var it=r3.results||[];
          var own=it.filter(function(x){return x.file_type!=='Folder';}).map(function(x){return T(prefix+' '+x.docname);});
          if(depth<=0) return own;
          return Promise.all(it.filter(function(x){return x.file_type==='Folder';}).map(function(x){ return filesIn(x.id,prefix+' '+x.docname,depth-1); }))
            .then(function(ls){ return [].concat.apply(own,ls); }); }).catch(function(){return [];}); }
        return Promise.all(subs.map(function(f){ return filesIn(f.id,'',1); }))
          .then(function(lists){ var files=[].concat.apply([],lists); return {folder:subs.length>0, files:files}; }); }); }).catch(function(){ return {folder:null, files:[]}; }); }
  // D44: whole-word name match, skipping generic words, so "Dr." or "Imaging" alone never counts as a match.
  var AGR_STOP={dr:1,doctor:1,and:1,of:1,physical:1,therapy:1,pt:1,chiropractic:1,chiro:1,imaging:1,urgent:1,care:1,clinic:1,health:1,healthcare:1,institute:1,spine:1,orthopedics:1,orthopedic:1,radiology:1,services:1,service:1,management:1,associates:1,family:1,pain:1,hospital:1,emergency:1,physicians:1,ambulance:1,mri:1,lien:1,liens:1,agreement:1,reduction:1};
  function agrWords(s){ return norm(s).split(' ').filter(function(w){ return w.length>=3 && !AGR_STOP[w] && !/^\d+$/.test(w); }); }
  function agrHit(names, files){ var ws=[]; names.forEach(function(n){ ws=ws.concat(agrWords(n)); }); if(!ws.length) return false;
    return files.some(function(f){ var fw=' '+norm(f)+' '; return ws.some(function(w){ return fw.indexOf(' '+w+' ')>=0; }); }); }
  // Companion cases (same DOL, "+N" in case name): used only to spot a cost billed to both.
  function readCompanions(caseId, dol){
    if(!dol) return Promise.resolve([]);
    var eps=['/api/v1/case/disbursement-overview/','/api/v1/case/lien-negotiations-overview/'];
    return Promise.all(eps.map(function(e){ return getJSON(e+'?page_size=200').catch(function(){return {results:[]};}); })).then(function(rs){
      var seen={}, list=[]; rs.forEach(function(r){ (r.results||[]).forEach(function(x){ if(String(x.id)!==String(caseId) && x._casename && x._casename.indexOf(dol)>=0 && !seen[x.id]){ seen[x.id]=1; list.push(x); } }); });
      return Promise.all(list.slice(0,4).map(function(x){ return get('/case/'+x.id+'/costs/').then(function(h){ return {id:x.id, name:x._casename, costs:readCosts(parse(h))}; }).catch(function(){return null;}); }));
    }).then(function(a){ return a.filter(Boolean); }); }

  function read(caseId){
    var base='/case/'+caseId+'/';
    return Promise.all([ get(base+'settlement/negotiations/'), get(base+'medical/treatment/'), get(base+'costs/'), get(base+'health/insurance/').catch(function(){return '';}) ]).then(function(h){
      var sd=parse(h[0]), cd=parse(h[2]);
      var header=readHeader(sd);
      var c={ caseId:String(caseId), header:header, summary:readSummary(sd), demands:readDemands(sd),
        medpayTotal:sectionTotal(sd,'Medpay / PIP Proceeds'), costsSettlement:sectionTotal(sd,'Costs'), feesSection:sectionTotal(sd,'Settlement Fees'),
        medTable:rowsOf(sd,'dataTableHealthLiensSettlementNego')||[], hiTable:rowsOf(sd,'dataTableHealthInsLiensSettlementNego')||[],
        attyTable:rowsOf(sd,'dataTableAttorneyLiensSettlementNego')||[], miscTable:rowsOf(sd,'dataTableMiscLiensSettlementNego')||[],
        advTable:rowsOf(sd,'dataTableAdvanceSettlementNego')||[],
        treatment:readTreatment(h[1]), costs:readCosts(cd), hi:h[3]?readHI(parse(h[3])):{} };
      return Promise.all([ readLienAgreements(caseId), readCompanions(caseId, header.dol) ]).then(function(x){ c.agreements=x[0]; c.companions=x[1]; return c; });
    }); }

  // ---------- model + checks ----------
  // opts: { fee:number|null, feeApprover, attyApprover, priorAttyNoLien:bool, priorAttyApprover, trust:[{payee,amount}] }
  function evaluate(c, opts){
    opts=opts||{}; var B=[], W=[], P=[];
    function block(msg,fix,tab){ B.push({msg:msg,fix:fix,tab:tab}); }
    function warn(msg,fix,tab){ W.push({msg:msg,fix:fix,tab:tab}); }
    function pass(msg){ P.push({msg:msg}); }
    var h=c.header, tm={}; (c.treatment||[]).forEach(function(l){tm[l.id]=l;});

    // Client info
    if(!h.clientName||!h.dol) block('Client name or date of loss missing from the case header.','Fix the case index in CasePeer.','edit-case');
    else pass('Client: '+h.clientName+' · DOL '+h.dol);
    if(h.age!=null && h.age<18) warn('Client is a minor (age '+h.age+'). Minor settlements need court approval before disbursing.',null,null);
    var otherFlags=h.flags.filter(function(f){return !/PRIOR ATTY/i.test(f);}); if(otherFlags.length) warn('Case notes in red on the header: '+otherFlags.map(function(f){return '"'+f+'"';}).join('; '),null,null);

    // Settlement amount
    var acc=[]; c.demands.forEach(function(d){ d.accepted.forEach(function(o){ acc.push({demand:d,offer:o}); }); });
    var gross=r2(acc.reduce(function(s,a){return s+(a.offer.amount||0);},0));
    if(!acc.length || !gross) block('No accepted settlement offer found.','Accept the offer on the Settlement tab.','settlement/negotiations');
    else pass('Settlement '+money(gross)+(acc.length>1?' ('+acc.length+' accepted offers)':''));
    if(c.medpayTotal) block('MedPay/PIP proceeds ('+money(c.medpayTotal)+') are on this case. The builder does not handle MedPay yet — build this one manually.',null,'settlement/negotiations');
    if(gross && c.summary.deposited!=null && c.summary.deposited < gross-0.005) warn('Settlement check not fully deposited yet ('+money(c.summary.deposited)+' of '+money(gross)+').',null,null);
    else if(gross) pass('Settlement deposited');

    // Fee (D8, D9)
    var feeStd=r2(gross/3), casepeerFee=null;
    c.demands.forEach(function(d){ if(d.accepted.length && /dollar/i.test(d.feeLogic) && d.feeAmount!=null) casepeerFee=(casepeerFee||0)+d.feeAmount; });
    if(c.feesSection) casepeerFee=c.feesSection; // fees already taken in CasePeer win
    var feeTotal = opts.fee!=null ? r2(opts.fee) : (casepeerFee!=null ? r2(casepeerFee) : feeStd);
    var feeReduced = !eq(feeTotal,feeStd);
    if(feeReduced && feeTotal>feeStd) block('Fee '+money(feeTotal)+' is MORE than 1/3 ('+money(feeStd)+').','Fix the fee.',null);
    else if(feeReduced && !opts.feeApprover) block('Fee reduced to '+money(feeTotal)+' (1/3 = '+money(feeStd)+'). Pick who approved the reduction.','Choose Mark, Moises, or Kevin below.',null);
    else if(feeReduced) pass('Fee reduced to '+money(feeTotal)+' — approved by '+opts.feeApprover);
    else pass('Fee 1/3 = '+money(feeStd));
    if(c.feesSection) warn('Fees were already taken in CasePeer on this case ('+money(c.feesSection)+').',null,null);

    // Attorney liens (D10, D11)
    var atty=[]; c.attyTable.forEach(function(r){ var a=amt(r.cells[2]); var o=amt(r.cells[1]);
      if(!r.accepted||a==null) block('Attorney lien "'+r.cells[0]+'" is not finalized.','Accept it with the final amount on the Settlement tab.','settlement/negotiations');
      else atty.push({key:'atty:'+r.cells[0], payee:r.cells[0], amount:a, original:o}); });
    var attyTotal=r2(atty.reduce(function(s,x){return s+x.amount;},0));
    var priorFlag=h.flags.some(function(f){return /PRIOR ATTY/i.test(f);});
    if(priorFlag && !c.attyTable.length && !opts.priorAttyNoLien) block('Case is flagged PRIOR ATTY. but has no attorney lien.','Add the prior attorney\'s lien in CasePeer, or confirm below that there is no lien.','settlement/negotiations');
    if(priorFlag && !c.attyTable.length && opts.priorAttyNoLien && !opts.priorAttyApprover) block('Confirmed no prior-attorney lien — pick who approved.',null,null);
    if(atty.length && !opts.attyApprover) block('Attorney lien total '+money(attyTotal)+' needs an approver.','Choose the approver below.',null);
    if(atty.length && opts.attyApprover) pass('Attorney lien '+money(attyTotal)+' — approved by '+opts.attyApprover+' (paid from KAL\'s fee)');
    if(attyTotal>feeTotal) block('Attorney liens ('+money(attyTotal)+') are larger than the fee ('+money(feeTotal)+').',null,null);
    var feeKal=r2(feeTotal-attyTotal);

    // Medical bills
    var meds=[], omitted=[], draftMeds=[], hha=[], hhaIds={}; (opts.hhaIds||[]).forEach(function(id){hhaIds[id]=1;});
    // D46 (v1.9): providers follow the Medical Treatment tab order (set by the CM to match the demand). Amounts still come from the Settlement tab.
    // Rows missing from the Treatment tab go after, in Settlement order; health insurance liens go last.
    c.medTable.forEach(function(r,si){
      var t=tm[r.lienId]||{}; var ord=(t.idx!=null?t.idx:100000+si); var name=t.provider||r.cells[0]; var orig=num(r.cells[1]); var a=amt(r.cells[10]);
      var hiPaid=num(r.cells[4])||t.hiPaid||0;
      if(/place\s*holder/i.test(r.cells[0]) || (!orig && !a)){ omitted.push(name); return; }
      var owed=num(r.cells[7]); if(owed==null) owed=(t.stillOwed!=null?t.stillOwed:orig);
      if(!r.accepted){
        // D33: an unaccepted provider can be moved to the Hold Harmless list (client pays directly).
        if(hhaIds[r.lienId]){ hha.push({payee:name, amount:r2(owed||orig||0), original:orig||0, lienId:r.lienId}); return; }
        B.push({msg:name+': lien not accepted / still pending.', fix:'Finalize and accept it on the Settlement tab — or, if the client will pay this provider directly, check the box.', tab:'settlement/negotiations', hhaId:r.lienId, hhaName:name, hhaAmount:r2(owed||orig||0)});
        draftMeds.push({payee:name, original:orig||0, amount:(a!=null?a:(owed||orig||0)), pending:true, ord:ord}); return; }
      if(a==null){ block(name+': no final amount entered.','Enter the final amount on the Settlement tab.','settlement/negotiations'); draftMeds.push({payee:name, original:orig||0, amount:owed||orig||0, pending:true, ord:ord}); return; }
      if(!orig && a>0){ block(name+': '+money(a)+' with no original bill amount.','Enter the original bill on the Medical Treatment tab.','medical/treatment'); return; }
      if(orig>0 && a>orig*0.7+0.005 && a>0) warn(name+': reduced only '+Math.round((1-a/orig)*100)+'% ('+money(orig)+' → '+money(a)+').',null,null);
      meds.push({ key:'med:'+r.lienId, payee:name, lienHolder:t.lienHolder||'', payTo:t.payTo||name, payAddress:t.payAddress||'', attn:t.attn||'', acct:t.acct||'', original:orig||0, amount:a, hiPaidOnly:(a===0 && hiPaid>0), ord:ord });
    });
    if(omitted.length) warn('Left off the document (blank or placeholder lines with no bill and $0): '+omitted.join(', ')+'.','Remove them from the case if they don\'t belong.','settlement/negotiations');
    // Providers on the Treatment tab that never made it to the Settlement tab (W2)
    if(c.treatment){ var inSet={}; c.medTable.forEach(function(r){ if(r.lienId) inSet[r.lienId]=1; });
      c.treatment.forEach(function(l){ if(!l.removed && l.kind!=='prior' && !inSet[l.id]) warn('Provider on the Treatment tab is not on the Settlement tab: '+l.provider+(l.original?' ('+money(l.original)+')':'')+'.','Add it to the settlement or remove it from the case.','medical/treatment'); });
    } else warn('Could not read the Medical Treatment tab, so providers were not cross-checked.',null,null);

    // Health insurance liens
    c.hiTable.forEach(function(r,hj){ var name=r.cells[0]; if(/no insurance checked/i.test(name)) return;
      var o=amt(r.cells[1]), a=amt(r.cells[3]);
      if(!a && !o){ warn(name+' is listed as health insurance with no amount. Confirm there is no lien and save the no-lien letter.','Remove it, or enter the final lien.','settlement/negotiations'); return; }
      if(!r.accepted){ block(name+' health insurance lien is not accepted.','Accept the final lien on the Settlement tab.','settlement/negotiations'); return; }
      var hi=(r.hiId&&c.hi&&c.hi[r.hiId])||{};
      meds.push({ key:'hi:'+(r.hiId||name), payee:name, payTo:hi.company||name, payAddress:hi.address||'', attn:'', acct:hi.file||'', original:o||a||0, amount:a||0, isHI:true, ord:200000+hj }); });
    function byOrd(a,b){ return a.ord-b.ord; }
    meds.sort(byOrd);

    // Addresses for Kevin's email (D35) — one warning per payee CasePeer has no address for.
    // Misc liens + advances (child support, loans)
    var misc=[], adv=[];
    c.miscTable.forEach(function(r){ var a=amt(r.cells[2]);
      if(!r.accepted||a==null) block('Lien "'+r.cells[0]+'" is not finalized.','Accept it with the final amount (enter $0 if released).','settlement/negotiations');
      else if(a>0) misc.push({key:'misc:'+r.cells[0], payee:r.cells[0], amount:a}); });
    c.advTable.forEach(function(r){ var a=amt(r.cells[5]);
      if(!r.accepted||a==null) block('Settlement advance "'+r.cells[0]+'" is not finalized.','Accept the payoff amount on the Settlement tab.','settlement/negotiations');
      else if(a>0) adv.push({key:'adv:'+r.cells[0], payee:r.cells[0], amount:a}); });
    if(misc.length||adv.length) pass('Other liens/advances included: '+misc.concat(adv).map(function(x){return x.payee+' '+money(x.amount);}).join(', '));

    // Costs
    var costSum=r2(c.costs.reduce(function(s,x){return s+x.amount;},0));
    if(c.costsSettlement!=null && !eq(costSum,c.costsSettlement)) block('Costs don\'t match: Costs tab adds up to '+money(costSum)+', Settlement tab shows '+money(c.costsSettlement)+'.','Update Running Costs on the Settlement tab, or fix the Costs tab.','costs');
    else pass('Costs '+money(costSum)+' ('+c.costs.length+' items)');
    c.costs.forEach(function(x){ if(/unknown/i.test(x.payee+' '+x.memo)) warn('Cost "'+x.payee+'" '+money(x.amount)+' — payee/memo says "unknown".','Fix the cost entry.','costs'); });
    // Reference numbers live in Invoice or in the memo (e.g. "REQ-20662217").
    function refs(x){ var r=[]; if(x.invoice && !/^n\/?a$/i.test(x.invoice)) r.push(x.invoice.toUpperCase());
      (String(x.memo).match(/REQ-?\d{5,}|\b\d{6,}\b/gi)||[]).forEach(function(t){ r.push(t.toUpperCase().replace('REQ','REQ-').replace('REQ--','REQ-')); }); return r; }
    var inv={}; c.costs.forEach(function(x){ refs(x).forEach(function(k){ (inv[k]=inv[k]||[]).push(x); }); });
    Object.keys(inv).forEach(function(k){ if(inv[k].length>1) warn('Reference '+k+' appears '+inv[k].length+' times in this case\'s costs.','Check for a double charge.','costs'); });
    (c.companions||[]).forEach(function(cp){ cp.costs.forEach(function(y){
      if(/split cost/i.test(y.memo)) return; var ry=refs(y);
      c.costs.forEach(function(x){ if(/split cost/i.test(x.memo) || !eq(x.amount,y.amount)) return;
        var shared=refs(x).filter(function(k){return ry.indexOf(k)>=0;});
        if(shared.length) warn('Cost '+x.payee+' '+money(x.amount)+' ('+shared[0]+') is also charged on companion case '+cp.name+'.','Split it, or remove it from one case.','costs'); }); }); });
    var costsGrouped=[], gi={}; c.costs.forEach(function(x){ var k=norm(x.payee)||x.payee; if(!gi[k]){ gi[k]={payee:x.payee, amount:0}; costsGrouped.push(gi[k]); } gi[k].amount=r2(gi[k].amount+x.amount); });

    // Lien agreements on file
    if(c.agreements && c.agreements.folder!==null){
      if(c.agreements.folder===false && !c.agreements.files.length) warn('No lien agreements found in Settlement documents. Save each reduction agreement in Settlement → Lien Agreements.',null,'documents/2/sort/0');
      else meds.forEach(function(m){ if(m.isHI||!m.amount) return;
        if(!agrHit([m.payee, m.lienHolder||''], c.agreements.files)) warn('No lien agreement found for '+m.payee+' in Settlement documents.','Upload the reduction agreement to Settlement → Lien Agreements, with the provider\'s name in the file name.','documents/2/sort/0'); }); }

    // Held in trust (D13)
    // D29/D33: Hold Harmless providers are NOT deducted — the client pays them directly.
    if(hha.length) warn('Hold Harmless Agreement added — client pays directly: '+hha.map(function(x){return x.payee+' '+money(x.amount);}).join(', ')+'. Reviewer: confirm.',null,null);
    var trust=(opts.trust||[]).filter(function(t){return t.payee && t.amount>0;}).map(function(t){return {payee:t.payee, amount:r2(t.amount)};});

    // Totals + completeness check against CasePeer's own box
    var medsTotal=r2(meds.reduce(function(s,m){return s+m.amount;},0));
    var medsOriginal=r2(meds.reduce(function(s,m){return s+(m.original||m.amount);},0));
    var miscTotal=r2(misc.reduce(function(s,x){return s+x.amount;},0)), advTotal=r2(adv.reduce(function(s,x){return s+x.amount;},0)), trustTotal=r2(trust.reduce(function(s,x){return s+x.amount;},0));
    var net=r2(gross-feeTotal-costSum-medsTotal-miscTotal-advTotal-trustTotal);
    // Draft mode (D34): includes pending lines at their current amount so the negotiator can see where the case stands.
    var medsDraft=meds.concat(draftMeds).sort(byOrd), medsDraftTotal=r2(medsDraft.reduce(function(s,m){return s+m.amount;},0));
    var medsDraftOriginal=r2(medsDraft.reduce(function(s,m){return s+(m.original||m.amount);},0));
    var netDraft=r2(gross-feeTotal-costSum-medsDraftTotal-miscTotal-advTotal-trustTotal);
    // CasePeer's box counts unaccepted lines at their original bill, so Hold Harmless lines are added back here (verified on Ibarra 2026-09-30).
    var hhaOrig=r2(hha.reduce(function(s,x){return s+(x.original||0);},0));
    var cpDeductions=r2((c.costsSettlement||0)+medsTotal+miscTotal+advTotal+attyTotal+hhaOrig);
    if(c.summary.liensCosts!=null && !eq(cpDeductions,c.summary.liensCosts) && !B.length)
      block('The builder could not account for every CasePeer deduction (CasePeer "liens & costs" '+money(c.summary.liensCosts)+' vs '+money(cpDeductions)+' found). Build this one manually and tell Moises.',null,'settlement/negotiations');
    if(gross && net<0) block('Client net is negative ('+money(net)+').',null,null);
    else if(gross) pass('Math ties — net to client '+money(net));

    var pay=payments(h, meds, atty, misc, adv, opts);
    var d={ clientName:h.clientName, dol:h.dol, gross:gross, feeTotal:feeTotal, feeStd:feeStd, feeReduced:feeReduced, feeKal:feeKal, priorAtty:atty,
      costs:costsGrouped, costsTotal:costSum, meds:meds, medsTotal:medsTotal, medsOriginal:medsOriginal,
      misc:misc, miscTotal:miscTotal, advances:adv, advTotal:advTotal, trust:trust, trustTotal:trustTotal, hha:hha, net:net, medsDraft:medsDraft, medsDraftTotal:medsDraftTotal, medsDraftOriginal:medsDraftOriginal, netDraft:netDraft, extraParas:[] };
    return { blocking:B, warnings:W, passed:P, disb:d, lang:h.lang, payments:pay.list, payIssues:pay.issues };
  }

  // ---------- Payments for Kevin's email (D36–D39) ----------
  // Payees whose memo is NOT name + DOB, and payees paid online. From Lorgia's list (2026-10-02) + Nubia's list.
  // To add one: add a line here. label = what goes after the client name; src = which CasePeer field holds the number.
  var PAYEE_RULES=[
    {re:/\bdhcs\b|department of health care services|^medi-cal$/i, label:'DHCS Acct #'},
    {re:/veteran|^va\b|\bv\.a\./i, label:'Ledger #', online:'https://www.pay.gov/public/form/start/1152111181'},
    {re:/\bumih\b|united medical imaging/i, label:'UMIH Acct #'},
    {re:/weststar/i, label:'Acct #'},
    {re:/paratus/i, label:'Reference #'},
    {re:/san diego emergency/i, label:'Acct #'},
    {re:/phoenix physical/i, label:'Acct #'},
    {re:/advantage plus/i, label:'Patient ID'},
    {re:/machinify/i, label:'Reference #', needAttn:true},
    {re:/vibrant\s*care/i, label:'Acct #'},
    {re:/\br\.\s?o\.\s?e\b|^roe\b|roe consult/i, label:'Invoice #'},
    {re:/katch|optum/i, label:'Event #', hiOnly:true},   // Optum also runs clinics ("Optum - Civic Center") — only health-insurance liens
    {re:/cep america/i, label:'Acct #'},
    {re:/rawlings/i, label:'Reference #'},
    {re:/workers.?\s*comp|\bowcp\b|department of labor/i, online:'Online only — see the case notes for instructions'}
  ];
  function ruleFor(names, kind){ for(var i=0;i<PAYEE_RULES.length;i++){ var r=PAYEE_RULES[i]; if(r.hiOnly && kind!=='hi') continue;
      if(names.some(function(n){ return n && r.re.test(n); })) return r; } return null; }
  function payments(h, meds, atty, misc, adv, opts){
    var list=[], issues=[], direct={}, useAcct={}; (opts.paidDirect||[]).forEach(function(k){direct[k]=1;}); (opts.memoAcct||[]).forEach(function(k){useAcct[k]=1;});
    var who=h.lastFirst;
    function add(x, kind, label){
      var rule=ruleFor([x.payTo, x.payee, x.lienHolder], kind);
      var p={ key:x.key, kind:kind, label:label||x.payee, payee:x.payee, payTo:x.payTo||x.payee, address:x.payAddress||'', attn:x.attn||'', amount:x.amount, acct:x.acct||'',
        online:rule&&rule.online||'', paidDirect:!!direct[x.key], memoLabel:'', memo:'', problems:[], rule:!!rule, hasAcct:!!x.acct };
      var lbl = rule&&rule.label ? rule.label : (useAcct[x.key] ? 'Acct #' : '');
      if(lbl){ p.memoLabel=lbl; p.memo=who+' – '+lbl+' '+(x.acct||'[NUMBER NEEDED]');
        if(!x.acct) p.problems.push({msg:lbl+' missing for the memo.', fix: kind==='hi' ? 'Enter it in the lien\'s "file number" on the Health Insurance tab.' : 'Enter it in the lien\'s "account number" on the Medical Treatment tab.'}); }
      else p.memo=who+' – DOB '+(h.dob||'[DOB]');
      if(!p.paidDirect && !p.online){
        if(!p.address) p.problems.push({msg:'No payment address.', fix: kind==='hi' ? 'Enter the subrogation company\'s address on the Health Insurance tab.' : (kind==='med' ? 'Fill in the Billing tab (payee + address) for '+(x.lienHolder||x.payee)+' in CasePeer.' : 'Add the address to this payee in CasePeer, or type it into the email.')});
        if(rule&&rule.needAttn && !p.attn) p.problems.push({msg:'Needs an Attention line (assigned analyst).', fix:'Put the analyst\'s name in "location name" on the Billing tab.'});
      }
      if(p.paidDirect) p.problems=p.problems.filter(function(z){ return !/memo/i.test(z.msg); });
      // prior attorney / misc / advances: CasePeer address not read yet — flagged in the email but do not block it
      p.blocking = (kind==='med'||kind==='hi') && p.problems.length>0;
      p.problems.forEach(function(z){ if(p.blocking) issues.push({payee:p.label, msg:z.msg, fix:z.fix, key:p.key}); });
      list.push(p); }
    meds.forEach(function(m){ if(m.amount>0) add(m, m.isHI?'hi':'med'); });
    atty.forEach(function(x){ add(x,'atty', x.payee+' (prior attorney lien)'); });
    misc.forEach(function(x){ add(x,'misc'); });
    adv.forEach(function(x){ add(x,'adv', x.payee+' (settlement advance)'); });
    return { list:list, issues:issues }; }
  // ---------- Kevin payment email (D35) ----------
  function buildEmail(c, R){
    var d=R.disb, h=c.header, NA='[ADDRESS NEEDED]', who=h.lastFirst;
    var P=R.payments||[]; var checks=P.filter(function(p){return !p.paidDirect && !p.online;}), online=P.filter(function(p){return !p.paidDirect && p.online;}), direct=P.filter(function(p){return p.paidDirect;});
    var medP=P.filter(function(p){return p.kind==='med'||p.kind==='hi';});
    var medChecks=medP.filter(function(p){return !p.paidDirect && !p.online;}), medOnline=medP.filter(function(p){return !p.paidDirect && p.online;}), medDirect=medP.filter(function(p){return p.paidDirect;});
    function sum(a){ return r2(a.reduce(function(s,p){return s+p.amount;},0)); }
    var zero=d.meds.filter(function(m){return !m.amount;});
    var rows=[['Settlement',money(d.gross)],['Attorney fee'+(d.feeReduced?' (reduced)':' (1/3)')+' – KAL Law, APC',money(d.feeKal)]];
    d.priorAtty.forEach(function(x){ rows.push(['Prior attorney – '+x.payee, money(x.amount)]); });
    rows.push(['Costs reimbursed – KAL Law, APC',money(d.costsTotal)]);
    rows.push(['Medical / lien checks ('+medChecks.length+')',money(sum(medChecks))]);
    if(medOnline.length) rows.push(['Medical / lien online payments ('+medOnline.length+')',money(sum(medOnline))]);
    if(medDirect.length) rows.push(['Medical / liens already paid directly – no check ('+medDirect.length+')',money(sum(medDirect))]);
    d.misc.forEach(function(x){ rows.push([x.payee, money(x.amount)]); }); d.advances.forEach(function(x){ rows.push([x.payee, money(x.amount)]); });
    if(d.trustTotal) rows.push(['Held in trust', money(d.trustTotal)]);
    rows.push(['Client',money(d.net)],['Total',money(r2(d.feeTotal+d.costsTotal+d.medsTotal+d.miscTotal+d.advTotal+d.trustTotal+d.net))]);
    var T=[], H=[];
    function both(t,hh){ T.push(t); H.push(hh==null?'<p>'+esc(t)+'</p>':hh); }
    function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
    function hl(t){ return /\[(ADDRESS|NUMBER) NEEDED\]/.test(t)?esc(t).replace(/\[(ADDRESS|NUMBER) NEEDED\]/g,'<span style="background:#ff0">[$1 NEEDED]</span>'):esc(t); }
    var subject='Disbursement Payment – '+who;
    both('Hello Kevin,'); both('Here are the payments for the '+who+' case. The client\'s signed disbursement and the settlement check are attached.');
    T.push(''); T.push('SUMMARY'); rows.forEach(function(r){ T.push(r[0]+': '+r[1]); });
    H.push('<p><b>Summary</b></p><table border="1" cellpadding="4" style="border-collapse:collapse">'+rows.map(function(r,i){return '<tr><td>'+esc(r[0])+'</td><td align="right">'+(i===rows.length-1?'<b>':'')+esc(r[1])+(i===rows.length-1?'</b>':'')+'</td></tr>';}).join('')+'</table>');
    if(checks.length){ T.push(''); T.push('CHECKS'); H.push('<p><b>Checks</b></p>');
      checks.forEach(function(p){ var addr=p.address||NA; var L=['Make check payable to: '+p.payTo]; if(p.attn) L.push('Attn: '+p.attn); L.push(addr); L.push('Memo: '+p.memo);
        T.push(p.label+': '+money(p.amount)); L.forEach(function(x){T.push(x);}); T.push('——————————————');
        H.push('<p><b>'+esc(p.label)+': '+esc(money(p.amount))+'</b><br>'+L.map(hl).join('<br>')+'</p><p>——————————————</p>'); }); }
    if(online.length){ T.push(''); T.push('ONLINE PAYMENTS — NO CHECK'); H.push('<p><b>Online payments — NO CHECK</b></p>');
      online.forEach(function(p){ var L=['NO CHECK. Pay online: '+p.online, 'Reference: '+p.memo];
        T.push(p.label+': '+money(p.amount)); L.forEach(function(x){T.push(x);}); T.push('——————————————');
        H.push('<p><b>'+esc(p.label)+': '+esc(money(p.amount))+'</b><br><span style="background:#ffe0b2"><b>NO CHECK.</b></span> Pay online: '+(/^https?:/.test(p.online)?'<a href="'+esc(p.online)+'">'+esc(p.online)+'</a>':esc(p.online))+'<br>Reference: '+hl(p.memo)+'</p><p>——————————————</p>'); }); }
    if(direct.length) both('ALREADY PAID DIRECTLY — DO NOT SEND A CHECK: '+direct.map(function(p){return p.label+' '+money(p.amount);}).join(', ')+'.',
      '<p><span style="background:#ffcdd2"><b>Already paid directly — do NOT send a check:</b></span> '+esc(direct.map(function(p){return p.label+' '+money(p.amount);}).join(', '))+'.</p>');
    if(zero.length) both('No payment (reduced to $0.00): '+zero.map(function(m){return m.payee;}).join(', ')+'.');
    if(d.hha && d.hha.length) both('Client pays directly (Hold Harmless Agreement signed): '+d.hha.map(function(x){return x.payee+' '+money(x.amount);}).join(', ')+'.');
    if(d.trust.length) both('Held in trust: '+d.trust.map(function(x){return x.payee+' '+money(x.amount);}).join(', ')+'.');
    T.push(''); both('Thank you,');
    var head='To: Kevin Kunde | CC: Bianca Salcedo; Kausar Sarwari | BCC: '+c.caseId+'@bcc.casepeer.com\nSubject: '+subject+'\nAttach: signed disbursement + settlement check\n\n';
    var full=T.join('\n');
    return { subject:subject, text:head+full, html:H.join(''), missing:(full.match(/\[(ADDRESS|NUMBER) NEEDED\]/g)||[]).length };
  }
  return { read:read, evaluate:evaluate, buildEmail:buildEmail, money:money, APPROVERS_FEE:APPROVERS_FEE, APPROVERS_ATTY:APPROVERS_ATTY };
})();
/* ===== PANEL UI =====
   A panel that slides in over the CasePeer case page. Uses a Shadow DOM so
   CasePeer's styles can't break it and it can't break CasePeer. */
(function(){
  var VERSION='1.9-pilot (2026-10-27)';
  var m=location.pathname.match(/\/case\/(\d+)\//);
  var old=document.getElementById('kal-disb-builder-host'); if(old) old.remove();
  var host=document.createElement('div'); host.id='kal-disb-builder-host';
  host.style.cssText='position:fixed;top:0;right:0;height:100vh;width:480px;max-width:100vw;z-index:2147483000;';
  document.body.appendChild(host);
  var root=host.attachShadow({mode:'open'});
  var CSS='*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}'+
    '.p{height:100%;background:#fff;border-left:1px solid #d0d5dd;box-shadow:-8px 0 24px rgba(0,0,0,.15);display:flex;flex-direction:column;color:#1d2433;font-size:13px}'+
    '.hd{background:#004d40;color:#fff;padding:12px 14px;display:flex;justify-content:space-between;align-items:flex-start}'+
    '.hd b{font-size:14px;letter-spacing:.3px}.hd .s{font-size:12px;opacity:.85;margin-top:2px}.x{background:none;border:0;color:#fff;font-size:20px;cursor:pointer;line-height:1}'+
    '.bd{flex:1;overflow:auto;padding:12px 14px}.ft{border-top:1px solid #e4e7ec;padding:10px 14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}'+
    '.sec{margin-bottom:14px}.sec h4{margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.5px}'+
    '.it{padding:6px 8px;border-radius:6px;margin-bottom:4px;line-height:1.35}.it .f{font-size:12px;opacity:.85;margin-top:2px}'+
    '.bl{background:#fdecea;border-left:3px solid #c62828}.wa{background:#fff6e0;border-left:3px solid #e0a100}.ok{background:#eef7ee;border-left:3px solid #2e7d32}'+
    'a{color:#00695c}.btn{border:1px solid #00695c;background:#00695c;color:#fff;border-radius:6px;padding:7px 12px;cursor:pointer;font-size:13px}'+
    '.btn.sec2{background:#fff;color:#00695c}.btn[disabled]{opacity:.4;cursor:not-allowed}'+
    'table{width:100%;border-collapse:collapse;font-size:12px}td{padding:3px 4px;border-bottom:1px solid #f0f2f5;vertical-align:top}td.r{text-align:right;white-space:nowrap}tr.t td{font-weight:700;border-top:1px solid #98a2b3}'+
    '.box{border:1px solid #e4e7ec;border-radius:8px;padding:8px 10px;margin-bottom:10px}label{display:block;margin:4px 0}select,input[type=text],input[type=number]{font-size:12px;padding:3px 5px;border:1px solid #d0d5dd;border-radius:4px}'+
    '.seg{display:inline-flex;border:1px solid #00695c;border-radius:6px;overflow:hidden}.seg button{border:0;background:#fff;color:#00695c;padding:4px 10px;cursor:pointer}.seg button.on{background:#00695c;color:#fff}'+
    '.mut{color:#667085;font-size:11px}.big{font-size:15px;font-weight:700}.hide{display:none}.tog{cursor:pointer;color:#00695c;font-size:12px}';
  root.innerHTML='<style>'+CSS+'</style><div class="p"><div class="hd"><div><div style="display:flex;align-items:center;gap:8px"><img alt="KAL" style="height:24px;display:block" src="data:image/png;base64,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"><b>DISBURSEMENT BUILDER</b></div><div class="s" id="cn">…</div></div><button class="x" id="x" title="Close">✕</button></div><div class="bd" id="bd"></div><div class="ft" id="ft"></div></div>';
  var $=function(id){return root.getElementById(id);};
  $('x').onclick=function(){host.remove();};
  var M=KDOCX.money;
  function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
  if(!m){ $('cn').textContent=''; $('bd').innerHTML='<div class="it wa">Open a case in CasePeer first, then click the bookmark again.</div>'; return; }
  var caseId=m[1], C=null, R=null, lang=null, showPassed=false;
  var opts={ fee:null, feeApprover:'', attyApprover:'', priorAttyNoLien:false, priorAttyApprover:'', trust:[], hhaIds:[], paidDirect:[], memoAcct:[] };

  function load(){
    $('bd').innerHTML='<div class="it">Reading CasePeer…<div class="f">Settlement · Treatment · Costs · Documents</div></div>'; $('ft').innerHTML='';
    KCORE.read(caseId).then(function(c){ C=c; if(lang==null) lang=c.header.lang; $('cn').textContent=c.header.caseTitle; render(); })
      .catch(function(e){ $('bd').innerHTML='<div class="it bl">'+esc(e.message)+'</div>'; $('ft').innerHTML='<button class="btn" id="rt">Try again</button>'; $('rt').onclick=load; });
  }
  function tabLink(t){ return t?' <a href="/case/'+caseId+'/'+t+'/" target="_blank">→ Open</a>':''; }
  function items(list,cls){ return list.map(function(x){ return '<div class="it '+cls+'">'+(cls==='bl'?'✗ ':cls==='wa'?'⚠ ':'✓ ')+esc(x.msg)+(x.fix||x.tab?'<div class="f">'+(x.fix?esc(x.fix):'')+tabLink(x.tab)+'</div>':'')+
      (x.hhaId?'<label class="f"><input type="checkbox" data-hha="'+x.hhaId+'"> Client pays directly (Hold Harmless) — '+M(x.hhaAmount)+'</label>':'')+'</div>'; }).join(''); }
  function sel(id,list,val){ return '<select id="'+id+'"><option value="">— approver —</option>'+list.map(function(a){return '<option'+(a===val?' selected':'')+'>'+esc(a)+'</option>';}).join('')+'</select>'; }

  function render(){
    R=KCORE.evaluate(C,opts); var d=R.disb, h=C.header;
    var hasAtty=C.attyTable.length>0, prior=h.flags.some(function(f){return /PRIOR ATTY/i.test(f);});
    var html='';
    html+='<div class="box"><div>Settlement <b>'+M(d.gross)+'</b> · Deposited '+M(C.summary.deposited)+'</div>'+
      '<div class="mut">DOL '+esc(h.dol)+' · '+(h.lang==='es'?'Spanish':'English')+'-speaking client</div></div>';
    // Inputs that change the result
    html+='<div class="box"><b>Attorney fee</b> <span class="mut">(rule: exactly 1/3 = '+M(d.feeStd)+')</span>'+
      '<label><input type="checkbox" id="fr"'+(d.feeReduced?' checked':'')+'> Fee was reduced</label>'+
      '<div id="frb" class="'+(d.feeReduced?'':'hide')+'">New fee $ <input type="number" step="0.01" id="fa" value="'+(d.feeReduced?d.feeTotal:'')+'" style="width:110px"> '+sel('fp',KCORE.APPROVERS_FEE,opts.feeApprover)+'</div>';
    if(hasAtty) html+='<div style="margin-top:6px"><b>Prior attorney lien</b> '+M(d.priorAtty.reduce(function(s,x){return s+x.amount;},0))+' <span class="mut">(comes out of KAL\'s fee)</span><br>Approved by '+sel('ap',KCORE.APPROVERS_ATTY,opts.attyApprover)+'</div>';
    if(prior && !hasAtty) html+='<div style="margin-top:6px"><label><input type="checkbox" id="pn"'+(opts.priorAttyNoLien?' checked':'')+'> Confirmed: prior attorney has <b>no</b> lien</label>'+(opts.priorAttyNoLien?'Approved by '+sel('pa',KCORE.APPROVERS_ATTY,opts.priorAttyApprover):'')+'</div>';
    html+='</div>';
    html+='<div class="box"><b>Held in trust</b> <span class="mut">(optional — money kept back for a pending bill)</span><div id="tr">'+
      opts.trust.map(function(t,i){return '<div style="margin-top:4px"><input type="text" placeholder="Payee" data-i="'+i+'" data-k="payee" value="'+esc(t.payee)+'" style="width:200px"> $ <input type="number" step="0.01" data-i="'+i+'" data-k="amount" value="'+(t.amount||'')+'" style="width:90px"> <a href="#" data-del="'+i+'">remove</a></div>';}).join('')+
      '</div><a href="#" id="ta" class="tog">+ add line</a></div>';
    if(d.hha.length) html+='<div class="box"><b>Hold Harmless Agreement</b> <span class="mut">(client pays directly — not deducted)</span>'+d.hha.map(function(x){return '<div>'+esc(x.payee)+' — '+M(x.amount)+' <a href="#" data-unhha="'+x.lienId+'">undo</a></div>';}).join('')+'</div>';
    // Results
    if(R.blocking.length) html+='<div class="sec"><h4 style="color:#c62828">✗ '+R.blocking.length+' must fix</h4>'+items(R.blocking,'bl')+'</div>';
    if(R.warnings.length) html+='<div class="sec"><h4 style="color:#b07d00">⚠ '+R.warnings.length+' to review</h4>'+items(R.warnings,'wa')+'</div>';
    html+='<div class="sec"><h4 style="color:#2e7d32">✓ '+R.passed.length+' passed <span class="tog" id="sp">'+(showPassed?'hide':'show')+'</span></h4>'+(showPassed?items(R.passed,'ok'):'')+'</div>';
    // Payments for Kevin's email (D36–D39)
    if(R.payments && R.payments.length){
      var ni=R.payIssues.length;
      html+='<div class="sec"><h4>Payments — Kevin email '+(ni?'<span style="color:#b07d00">⚠ '+ni+' need'+(ni===1?'s':'')+' info</span>':'<span style="color:#2e7d32">✓ ready</span>')+'</h4>'+
        R.payments.map(function(p){ var bad=p.blocking, soft=!p.blocking&&p.problems.length;
          var body='';
          if(p.paidDirect) body+='<div class="f"><b>Already paid directly — no check.</b></div>';
          else if(p.online) body+='<div class="f"><b>NO CHECK.</b> Pay online: '+esc(p.online)+'</div>';
          else body+='<div class="f">Pay to: '+esc(p.payTo)+(p.attn?'<br>Attn: '+esc(p.attn):'')+'<br>'+(p.address?esc(p.address):'<b>[ADDRESS NEEDED]</b>')+'</div>';
          if(!p.paidDirect) body+='<div class="f">'+(p.online?'Reference':'Memo')+': '+esc(p.memo)+'</div>';
          body+=p.problems.map(function(z){return '<div class="f">→ '+esc(z.msg)+(z.fix?' '+esc(z.fix):'')+'</div>';}).join('');
          body+='<label class="f"><input type="checkbox" data-pd="'+esc(p.key)+'"'+(p.paidDirect?' checked':'')+'> Paid directly (no check from KAL)</label>';
          if(!p.rule && p.hasAcct && !p.paidDirect && !p.online) body+='<label class="f"><input type="checkbox" data-ma="'+esc(p.key)+'"'+(opts.memoAcct.indexOf(p.key)>=0?' checked':'')+'> Use account # in memo instead of DOB</label>';
          return '<div class="it '+(bad?'wa':soft?'wa':'ok')+'">'+(bad||soft?'⚠ ':'✓ ')+'<b>'+esc(p.label)+'</b> '+M(p.amount)+body+'</div>'; }).join('')+'</div>';
    }
    // Preview
    if(!R.blocking.length){
      html+='<div class="sec"><h4>Preview</h4><table>'+
        '<tr><td>Recovered</td><td class="r">'+M(d.gross)+'</td></tr><tr><td>Attorney fee'+(d.feeReduced?' (reduced)':' (1/3)')+'</td><td class="r">'+M(d.feeTotal)+'</td></tr>'+
        d.priorAtty.map(function(p){return '<tr><td class="mut">&nbsp;&nbsp;of which prior attorney: '+esc(p.payee)+'</td><td class="r mut">'+M(p.amount)+'</td></tr>';}).join('')+
        '<tr><td>Costs ('+d.costs.length+')</td><td class="r">'+M(d.costsTotal)+'</td></tr>'+
        d.meds.map(function(x){return '<tr><td>&nbsp;&nbsp;'+esc(x.payee)+(x.lienHolder&&x.lienHolder!==x.payee?' <span class="mut">('+esc(x.lienHolder)+')</span>':'')+'</td><td class="r">'+M(x.amount)+(x.original>x.amount+0.004?' <span class="mut">of '+M(x.original)+'</span>':'')+'</td></tr>';}).join('')+
        '<tr><td>Medical / liens</td><td class="r">'+M(d.medsTotal)+'</td></tr>'+
        (d.misc.length?'<tr><td>Other liens</td><td class="r">'+M(d.miscTotal)+'</td></tr>':'')+(d.advances.length?'<tr><td>Settlement advances</td><td class="r">'+M(d.advTotal)+'</td></tr>':'')+(d.trust.length?'<tr><td>Held in trust</td><td class="r">'+M(d.trustTotal)+'</td></tr>':'')+
        '<tr class="t"><td>NET TO CLIENT</td><td class="r big">'+M(d.net)+'</td></tr></table></div>';
    }
    html+='<div class="mut">Read-only: this tool never changes anything in CasePeer. v'+VERSION+'</div>';
    $('bd').innerHTML=html;
    $('ft').innerHTML='<span class="seg"><button id="les" class="'+(lang==='es'?'on':'')+'">Español</button><button id="len" class="'+(lang==='en'?'on':'')+'">English</button></span>'+
      '<button class="btn sec2" id="rc" title="Re-read CasePeer after you fix something">Re-check</button>'+
      '<button class="btn" id="bw"'+(R.blocking.length?' disabled title="Fix the red items first"':'')+'>Download Final</button>'+
      '<button class="btn sec2" id="bd2" title="Draft for your own review — marked NOT FOR SIGNATURE, no signature lines">Download Draft</button>'+
      '<button class="btn sec2" id="cr" title="Copy a text summary to paste in Teams">Copy report</button>'+
      '<button class="btn sec2" id="ce"'+(R.blocking.length?' disabled title="Fix the red items first"':(R.payIssues.length?' disabled title="Fill in the payment info marked ⚠ first"':' title="Copy Kevin\'s payment email — paste into Outlook"'))+'>Copy Kevin email</button>';
    wire();
  }
  function wire(){
    var fr=$('fr'); fr.onchange=function(){ if(fr.checked){ $('frb').className=''; } else { opts.fee=R.disb.feeStd; opts.feeApprover=''; render(); } };
    var fa=$('fa'); if(fa) fa.onchange=function(){ var v=parseFloat(fa.value); opts.fee=isNaN(v)?null:v; render(); };
    var fp=$('fp'); if(fp) fp.onchange=function(){ opts.feeApprover=fp.value; render(); };
    var ap=$('ap'); if(ap) ap.onchange=function(){ opts.attyApprover=ap.value; render(); };
    var pn=$('pn'); if(pn) pn.onchange=function(){ opts.priorAttyNoLien=pn.checked; render(); };
    var pa=$('pa'); if(pa) pa.onchange=function(){ opts.priorAttyApprover=pa.value; render(); };
    $('ta').onclick=function(e){ e.preventDefault(); opts.trust.push({payee:'',amount:0}); render(); };
    Array.prototype.forEach.call($('tr').querySelectorAll('input'),function(inp){ inp.onchange=function(){ var t=opts.trust[+inp.getAttribute('data-i')]; var k=inp.getAttribute('data-k'); t[k]=k==='amount'?(parseFloat(inp.value)||0):inp.value; render(); }; });
    Array.prototype.forEach.call($('tr').querySelectorAll('[data-del]'),function(a){ a.onclick=function(e){ e.preventDefault(); opts.trust.splice(+a.getAttribute('data-del'),1); render(); }; });
    Array.prototype.forEach.call(root.querySelectorAll('[data-hha]'),function(cb){ cb.onchange=function(){ var id=cb.getAttribute('data-hha'); if(cb.checked && opts.hhaIds.indexOf(id)<0) opts.hhaIds.push(id); render(); }; });
    Array.prototype.forEach.call(root.querySelectorAll('[data-unhha]'),function(a){ a.onclick=function(e){ e.preventDefault(); var id=a.getAttribute('data-unhha'); opts.hhaIds=opts.hhaIds.filter(function(x){return x!==id;}); render(); }; });
    $('sp').onclick=function(){ showPassed=!showPassed; render(); };
    $('les').onclick=function(){ lang='es'; render(); }; $('len').onclick=function(){ lang='en'; render(); };
    $('rc').onclick=load;
    function dl(draft){
      var bytes=KDOCX.build(R.disb,lang,{draft:draft, openItems:R.blocking.map(function(x){return x.msg;})});
      var blob=new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
      var a=document.createElement('a'); a.href=URL.createObjectURL(blob);
      a.download=(draft?'DRAFT - ':'')+C.header.lastFirst+' - Disbursement ('+(lang==='es'?'ES':'EN')+') '+new Date().toISOString().slice(0,10)+'.docx';
      document.body.appendChild(a); a.click(); setTimeout(function(){URL.revokeObjectURL(a.href); a.remove();},1000); }
    $('bw').onclick=function(){ if(!R.blocking.length) dl(false); };
    $('bd2').onclick=function(){ dl(true); };
    Array.prototype.forEach.call(root.querySelectorAll('[data-pd]'),function(cb){ cb.onchange=function(){ var k=cb.getAttribute('data-pd'); opts.paidDirect=opts.paidDirect.filter(function(x){return x!==k;}); if(cb.checked) opts.paidDirect.push(k); render(); }; });
    Array.prototype.forEach.call(root.querySelectorAll('[data-ma]'),function(cb){ cb.onchange=function(){ var k=cb.getAttribute('data-ma'); opts.memoAcct=opts.memoAcct.filter(function(x){return x!==k;}); if(cb.checked) opts.memoAcct.push(k); render(); }; });
    $('ce').onclick=function(){ if(R.blocking.length||R.payIssues.length) return; var e=KCORE.buildEmail(C,R);
      var done=function(){ $('ce').textContent=e.missing?'Copied — '+e.missing+' address'+(e.missing>1?'es':'')+' needed':'Copied ✓'; setTimeout(function(){$('ce').textContent='Copy Kevin email';},2500); };
      var fail=function(){ $('bd').insertAdjacentHTML('afterbegin','<textarea style="width:100%;height:200px">'+esc(e.text)+'</textarea>'); };
      try{ if(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write){
          navigator.clipboard.write([new ClipboardItem({'text/html':new Blob([e.html],{type:'text/html'}),'text/plain':new Blob([e.text],{type:'text/plain'})})]).then(done,function(){ navigator.clipboard.writeText(e.text).then(done,fail); });
        } else navigator.clipboard.writeText(e.text).then(done,fail); }catch(x){ fail(); } };
    $('cr').onclick=function(){ var d=R.disb, L=[];
      L.push('Disbursement check — '+C.header.caseTitle); L.push('Settlement '+M(d.gross)+' | Fee '+M(d.feeTotal)+(d.feeReduced?' (reduced, approved by '+opts.feeApprover+')':' (1/3)')+' | Costs '+M(d.costsTotal)+' | Medical/liens '+M(d.medsTotal)+' | Net to client '+M(d.net));
      if(R.blocking.length){ L.push('MUST FIX:'); R.blocking.forEach(function(x){L.push(' - '+x.msg);}); }
      if(R.warnings.length){ L.push('REVIEW:'); R.warnings.forEach(function(x){L.push(' - '+x.msg);}); }
      if(R.payIssues.length){ L.push('PAYMENT INFO NEEDED (Kevin email):'); R.payIssues.forEach(function(x){L.push(' - '+x.payee+': '+x.msg);}); }
      L.push('Passed: '+R.passed.length+' checks. (KAL Disbursement Builder v'+VERSION+')');
      var t=L.join('\n'); (navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){ $('cr').textContent='Copied ✓'; setTimeout(function(){$('cr').textContent='Copy report';},1500); },function(){ $('bd').insertAdjacentHTML('afterbegin','<textarea style="width:100%;height:140px">'+esc(t)+'</textarea>'); }); };
  }
  load();
})();
