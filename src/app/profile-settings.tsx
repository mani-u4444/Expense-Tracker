"use client";

import { useRef, useState } from "react";
import { Camera, Check, CircleUserRound, Mail, Phone, ShieldCheck, Trash2, UserRound, Wand2 } from "lucide-react";
import { getSupabase } from "@/lib/supabase-browser";
import type { ProfileInfo } from "./profile-menu";

type Props = { connected: boolean; profile: ProfileInfo; onSaved: (profile: ProfileInfo) => void; say: (message: string) => void };

/** Read a 96px JPEG data-URL out of an image file so avatars stay tiny inside user metadata. */
function fileToAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) return reject(new Error("Choose an image file (PNG or JPG)."));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that image."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("Could not read that image."));
      image.onload = () => {
        const size = 96;
        const canvas = document.createElement("canvas");
        canvas.width = size; canvas.height = size;
        const context = canvas.getContext("2d");
        if (!context) return reject(new Error("Image editing is not available in this browser."));
        const side = Math.min(image.width, image.height);
        context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default function ProfileSettings({ connected, profile, onSaved, say }: Props) {
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [working, setWorking] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dirty = name.trim() !== profile.name || phone.trim() !== profile.phone || avatar !== profile.avatar;

  async function pickFile(file?: File) {
    if (!file) return;
    try {
      const dataUrl = await fileToAvatar(file);
      if (dataUrl.length > 90_000) return say("That photo is too detailed — try a smaller image.");
      setAvatar(dataUrl);
    } catch (error) { say(error instanceof Error ? error.message : "Could not use that photo."); }
    finally { if (fileInput.current) fileInput.current.value = ""; }
  }
  async function save() {
    const supabase = getSupabase();
    if (!connected || !supabase) return say("Profile editing needs a signed-in account.");
    if (!name.trim()) return say("Enter your name.");
    setWorking(true);
    try {
      const { error } = await supabase.auth.updateUser({ data: { full_name: name.trim(), phone: phone.trim(), avatar_url: avatar } });
      if (error) throw error;
      onSaved({ ...profile, name: name.trim(), phone: phone.trim(), avatar });
      say("Profile updated successfully");
    } catch (error) { say(error instanceof Error ? error.message : "Could not save your profile."); }
    finally { setWorking(false); }
  }

  return (
    <section className="panel settings-panel profile-panel">
      <div className="settings-heading"><span className="settings-icon violet"><UserRound size={21} /></span><div><h2>My profile</h2><p>How you appear across dailywise.</p></div></div>
      {!connected && <p className="profile-demo-note"><Wand2 size={15} /> You’re browsing the demo workspace. Sign in to create a real profile — demo actions never touch real account information.</p>}
      <div className="profile-editor">
        <div className="profile-photo-wrap">
          {avatar ? <span className="profile-photo" style={{ backgroundImage: `url(${avatar})` }} /> : <span className="profile-photo profile-photo-fallback"><CircleUserRound size={44} strokeWidth={1.4} /></span>}
          <input ref={fileInput} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { void pickFile(event.target.files?.[0]); }} />
          <div className="profile-photo-actions">
            <button className="outline-btn" disabled={!connected || working} onClick={() => fileInput.current?.click()}><Camera size={15} /> {avatar ? "Change photo" : "Upload photo"}</button>
            {avatar && <button className="auth-text-link" disabled={!connected || working} onClick={() => setAvatar("")}><Trash2 size={13} /> Remove</button>}
          </div>
          <small className="profile-photo-hint">Resized to a small avatar and stored with your account only.</small>
        </div>
        <div className="profile-fields">
          <label className="form-field"><span>Full name</span><input placeholder="Your name" value={name} disabled={!connected} onChange={event => setName(event.target.value)} /></label>
          <label className="form-field"><span><Mail size={12} /> Email address</span><input value={profile.email} disabled readOnly /></label>
          <label className="form-field"><span><Phone size={12} /> Phone number</span><input placeholder="+91 98765 43210" value={phone} disabled={!connected} onChange={event => setPhone(event.target.value)} /></label>
          <div className="profile-save-row">
            <button className="primary-btn" disabled={!connected || !dirty || working} onClick={save}><Check size={16} /> {working ? "Saving..." : "Save profile"}</button>
            <span className="profile-private"><ShieldCheck size={13} /> Stored in your account metadata — never shared.</span>
          </div>
        </div>
      </div>
    </section>
  );
}
