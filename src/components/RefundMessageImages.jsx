import {useEffect,useRef,useState} from 'react';
import {ImagePlus,X} from 'lucide-react';
import {apiRefundMessageImage} from '../api/client';

export function RefundMessageComposer({onSubmit,busy}){
  const [files,setFiles]=useState([]),[previews,setPreviews]=useState([]),[error,setError]=useState('');
  const picker=useRef(null);
  useEffect(()=>{
    const images=files.map(file=>({url:URL.createObjectURL(file),name:file.name}));setPreviews(images);
    return()=>images.forEach(image=>URL.revokeObjectURL(image.url));
  },[files]);
  function select(event){
    const selected=[...files,...Array.from(event.target.files||[])];event.target.value='';
    if(selected.length>3){setError('Attach up to 3 pictures per message.');return;}
    if(selected.some(file=>!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024)){setError('Use JPG, PNG or WEBP pictures, up to 5 MB each.');return;}
    setError('');setFiles(selected);
  }
  return <form data-action="message" onSubmit={async event=>{if(await onSubmit(event,files)){setFiles([]);setError('');}}} className="shrink-0 border-t border-emerald-100 pt-3">
    <fieldset disabled={busy} className="space-y-3">
      <label className="block text-xs text-slate-600">Message (never include PIN, OTP or password)<textarea name="message" required={!files.length} rows={2} maxLength={2000} placeholder="Write a message..." className="mt-1 block w-full resize-none rounded-xl border border-emerald-200 bg-white p-3 text-sm text-slate-800"/></label>
      {previews.length>0&&<ul aria-label="Selected pictures" className="flex flex-wrap gap-3">{previews.map((preview,index)=><li key={preview.url} className="relative"><img src={preview.url} alt={`Selected picture ${index+1}`} className="h-16 w-16 rounded-lg border object-cover"/><button type="button" onClick={()=>setFiles(current=>current.filter((_,i)=>i!==index))} aria-label={`Remove picture ${index+1}`} className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-white text-slate-800 shadow"><X size={14}/></button></li>)}</ul>}
      {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
      <div className="flex items-center justify-between gap-3"><input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={select} className="hidden" tabIndex={-1} aria-label="Choose chat pictures"/><button type="button" onClick={()=>picker.current?.click()} className="flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"><ImagePlus size={20} aria-hidden="true"/>Add pictures</button><button className="rounded-full bg-emerald-800 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy?'Sending...':'Send message'}</button></div>
      <p className="text-[11px] text-slate-500">Up to 3 pictures per message · JPG, PNG or WEBP · 5 MB each.</p>
    </fieldset>
  </form>;
}

export default function RefundMessageImage({orderId,attachmentId,admin=false}){
  const [url,setUrl]=useState(''),[error,setError]=useState(false),[expanded,setExpanded]=useState(false),[retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true,objectUrl;const controller=new AbortController();setUrl('');setError(false);
    apiRefundMessageImage(orderId,attachmentId,admin,controller.signal).then(blob=>{if(active){objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);}}).catch(()=>{if(active)setError(true);});
    return()=>{active=false;controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[orderId,attachmentId,admin,retry]);
  if(error)return <button type="button" onClick={()=>setRetry(value=>value+1)} className="mt-2 underline">Picture unavailable. Retry</button>;
  if(!url)return <p className="mt-2 text-xs opacity-70">Loading picture...</p>;
  return <button type="button" onClick={()=>setExpanded(value=>!value)} aria-label={expanded?'Shrink attached picture':'Enlarge attached picture'} aria-expanded={expanded} className="mt-2 block max-w-full overflow-hidden rounded-xl"><img src={url} alt="Chat picture attachment" className={expanded?'max-h-[60dvh] w-full object-contain':'max-h-40 max-w-full object-contain'}/></button>;
}
