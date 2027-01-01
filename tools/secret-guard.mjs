import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

const names = ["WEB_PUSH_PRIVATE_KEY","VAPID_PRIVATE_KEY","MEETZO_KEYSTORE_PASSWORD","MEETZO_KEY_PASSWORD","KEYSTORE_PASSWORD","KEY_PASSWORD","JWT_SECRET","REFRESH_SECRET","INTERNAL_SECRET","OTP_SECRET","GOOGLE_CLIENT_SECRET","RESEND_API_KEY","RAZORPAY_KEY_SECRET","RAZORPAY_WEBHOOK_SECRET","TELEGRAM_BOT_TOKEN","TELEGRAM_WEBHOOK_SECRET","CLOUDFLARE_API_TOKEN","NVIDIA_API_KEY","TURN_SHARED_SECRET"];
const named = new RegExp("\\b("+names.join("|")+")\\b\\s*[\"']?\\s*[:=]\\s*([\"'])([^\"'\\r\\n]+)\\2","gi");
const env = new RegExp("^\\s*(?:"+names.join("|")+")\\s*=\\s*([^#\\r\\n]+)","i");
const signing = /\b(storePassword|keyPassword)\s*(?:=\s*)?["']([^"'\r\n]+)["']/gi;
const formats = [
 ["private-key-block", /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/],
 ["github-token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,})\b/],
 ["aws-access-key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
];
const fixture = /(?:^|\/)(?:tests?|androidTest|__tests__)(?:\/|$)|(?:^|\/)(?:test[-_.]|[^/]+\.(?:test|spec)\.)/i;
function allowed(value,path,name){
 if (!value || value==="..." || /^(?:<[^>]+>|\$\{[^}]+\}|(?:your|replace|change|placeholder|example|dummy)[-_ ][\w .-]+|not[-_ ]configured|redacted)$/i.test(value)) return true;
 if (/\.sh$/.test(path) && /^(?:\$[A-Z_][\w]*|\$\{[^}]+\}|\\?\$\([^\r\n]*\))$/.test(value)) return true;
 if ((fixture.test(path)||/^tools\/(?:ecosystem|quota)-harness\.mjs$/.test(path)) && /^(?:[\w.-]*[-_]test[-_][\w.-]+|(?:test|dev|fake|fixture|harness)[-_ ][\w .-]+|[\w.-]+[-_]harness[-_][\w.-]+)$/i.test(value)) return true;
 return value==="android" && path==="meetzo-kotlin-android/app/build.gradle" && /^(storePassword|keyPassword)$/i.test(name);
}
export function inspectPath(path){
 const file=basename(path);
 if (/^\.env(?:\..*)?$/i.test(file)&& !/^\.env\.(?:example|sample|template)$/i.test(file)) return "tracked-environment-file";
 if (/\.(?:jks|keystore|p12|pfx|pkcs12|key)$/i.test(file)||/^(?:key|keystore)\.properties$/i.test(file)||/^(?:credentials|service-account[^/]*)\.json$/i.test(file)) return "tracked-credential-file";
 return null;
}
export function inspectText(path,text){
 const hits=[];
 if(path==="tools/secret-guard.mjs") return hits;
 for(const [index,line] of text.split(/\r?\n/).entries()){
  const add=kind=>hits.push({path,line:index+1,kind});
  for(const [kind,pattern] of formats) if(pattern.test(line)) add(kind);
  for(const m of line.matchAll(named)) if(!allowed(m[3],path,m[1])) add(m[1]);
  const match=line.match(env);
  if(match && /(?:^|\/)\.env(?:\.|$)|\.(?:md|sh|ya?ml|properties|conf|ini)$/i.test(path) && !allowed(match[1].trim().replace(/^["']|["']$/g,""),path,"environment")) add("literal-environment-secret");
  for(const m of line.matchAll(signing)) if(!allowed(m[2],path,m[1])) add(m[1]);
 }
 return hits;
}
export function runTrackedScan(){
 const paths=execFileSync("git",["ls-files","-z"],{encoding:"utf8",maxBuffer:32*1024*1024}).split("\0").filter(Boolean);
 const hits=[];
 for(const path of paths){
  const kind=inspectPath(path);
  if(kind) hits.push({path,kind});
  const bytes=readFileSync(path);
  if(!bytes.includes(0)) hits.push(...inspectText(path,bytes.toString("utf8")));
 }
 return {files:paths.length,hits};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const result=runTrackedScan();
 for(const hit of result.hits) console.error(hit.path+":"+(hit.line??0)+": "+hit.kind);
 if(result.hits.length){console.error("Secret guard blocked changes; remove and rotate exposed credentials.");process.exitCode=1;}
 else console.log("Secret guard checked "+result.files+" tracked files; no targeted matches.");
}
