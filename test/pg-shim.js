/* Minimal stand-in for the `pg` pool that runs queries through the psql program, so the real SQL
   can be tested without npm packages. Test use only. */
const{spawn}=require('child_process');
const lit=v=>v===null||v===undefined?'NULL':typeof v==='number'||typeof v==='boolean'?String(v):"'"+String(v).replace(/'/g,"''")+"'";
function client(url){
  const p=spawn('psql',[url,'-qAtX'],{stdio:['pipe','pipe','pipe']});
  let out='',wake=null,errors='';p.stdout.on('data',d=>{out+=d;wake&&wake()});p.stderr.on('data',d=>{errors+=d});
  let chain=Promise.resolve(),n=0;
  const run=async(sql,params)=>{
    let s=sql.trim().replace(/;$/,'').replace(/\$(\d+)/g,(m,i)=>lit(params[i-1]));
    const kind=s.split(/\s/)[0].toLowerCase(),wrap=!params.raw&&['select','insert','update','delete'].includes(kind);
    if(wrap){if(kind!=='select'&&!/\breturning\b/i.test(s))s+=' returning 1 as _one';s=`with _r as (${s}) select coalesce(json_agg(_r),'[]'::json)::text from _r`}
    const end='__END'+(++n)+'__';
    p.stdin.write(s+';\n\\echo '+end+' :ERROR\n');
    const re=new RegExp(end+' (true|false)\\n');
    while(!re.test(out))await new Promise(r=>{wake=r});
    const m=out.match(re),body=out.slice(0,m.index);out=out.slice(m.index+m[0].length);
    if(m[1]==='true'){await new Promise(r=>setTimeout(r,30));const e=errors;errors='';throw new Error(e.trim()||'query failed')}
    const rows=wrap?JSON.parse(body.trim()):[];return{rows,rowCount:rows.length};
  };
  const query=(sql,params=[])=>{const r=chain.then(()=>run(sql,params));chain=r.catch(()=>{});return r};
  return{query,end:()=>p.stdin.end(),release(){p.stdin.end()}};
}
function pool(url){const main=client(url);return{query:main.query,connect:async()=>client(url),end:main.end}}
module.exports={pool};
