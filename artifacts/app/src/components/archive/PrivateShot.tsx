import { useState, useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";

export const shotPattern = /^\[private-screenshot\] (shot-\d{10,16}-[a-f0-9]{8}\.(?:png|webp))(?:\r?\n|$)/;
export default function PrivateShot({ name }: { name: string }) {
  const { user } = useAuth();
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const uid = user?.id;
  useEffect(() => {
    let current = true, objectUrl = "";
    setFailed(false);
    setSrc("");
    if (!uid || !shotPattern.test("[private-screenshot] " + name)) return;
    void supabase.storage.from("archive-library-private").download(uid + "/" + name)
      .then(({data,error}) => {
        if (!current) return;
        if (!data || error) { setFailed(true); return; }
        // Never navigate to an arbitrary executable type from a storage object.
        objectUrl = URL.createObjectURL(data.slice(0, data.size, name.endsWith(".png") ? "image/png" : "image/webp"));
        setSrc(objectUrl);
      }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [name, uid, retry]);
  if (failed) return <button onClick={() => setRetry(n => n+1)}>Screenshot unavailable · Retry</button>;
  if (!src) return <p role="status">Loading private screenshot…</p>;
  return <figure className="my-4">
    <img className="max-w-full rounded-xl" src={src} alt="Private screenshot" onError={() => setFailed(true)} />
    <a className="mt-2 inline-block text-sm text-primary" href={src} download={name}>Download screenshot</a>
  </figure>;
}
