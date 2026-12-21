import React, { useEffect, useRef, useState } from "react";
import { API_ORIGIN, request } from "../api";
import { Card, Problem, useSession } from "./ui";

/** One-to-one WebRTC call. The second person to join makes the offer. */
export default function VideoCall({ appointment, onClose }) {
  const { token } = useSession();
  const mine = useRef(null), theirs = useRef(null), media = useRef(null);
  const [state, setState] = useState("Asking for your camera and microphone…");
  const [error, setError] = useState("");
  const [on, setOn] = useState({ audio: true, video: true });

  useEffect(() => {
    let closed = false, socket, peer, waiting = [], iceServers = [];
    const send = (m) => socket?.readyState === 1 && socket.send(JSON.stringify(m));
    const fresh = () => {
      peer?.close();
      waiting = [];
      peer = new RTCPeerConnection({ iceServers });
      media.current.getTracks().forEach((t) => peer.addTrack(t, media.current));
      peer.onicecandidate = (e) => e.candidate && send({ type: "candidate", candidate: e.candidate });
      peer.ontrack = (e) => { if (theirs.current) theirs.current.srcObject = e.streams[0]; };
      const self = peer;
      peer.onconnectionstatechange = () => {
        if (self !== peer) return;
        if (peer.connectionState === "connected") setState("Connected");
        if (peer.connectionState === "failed") setState("The connection failed. Leave the call and join again.");
      };
    };
    const describe = async (d) => {
      await peer.setRemoteDescription(d);
      for (const c of waiting.splice(0)) await peer.addIceCandidate(c);
    };
    async function handle(m) {
      if (m.type === "ready") {
        if (!m.other_here) { setState("Waiting for the other person to join…"); return; }
        setState("Connecting…"); fresh();
        await peer.setLocalDescription(await peer.createOffer());
        send({ type: "offer", sdp: peer.localDescription.sdp });
      } else if (m.type === "joined") setState("Connecting…");
      else if (m.type === "offer") {
        fresh(); await describe(m);
        await peer.setLocalDescription(await peer.createAnswer());
        send({ type: "answer", sdp: peer.localDescription.sdp });
      } else if (m.type === "answer") await describe(m);
      else if (m.type === "candidate") {
        if (peer?.remoteDescription) await peer.addIceCandidate(m.candidate); else waiting.push(m.candidate);
      } else if (m.type === "left") {
        peer?.close(); peer = null;
        if (theirs.current) theirs.current.srcObject = null;
        setState("The other person left. Waiting for them to come back…");
      }
    }
    (async () => {
      if (!navigator.mediaDevices) throw new Error("Video needs a secure address (https) or this computer's own address.");
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
        .catch(() => { throw new Error("The camera or microphone could not be used. Allow both in your browser and try again."); });
      if (closed) { stream.getTracks().forEach((t) => t.stop()); return; }
      media.current = stream;
      mine.current.srcObject = stream;
      iceServers = (await request("/calls/settings", { token })).ice_servers;
      if (closed) return;
      socket = new WebSocket(`${API_ORIGIN.replace(/^http/, "ws")}/api/calls/${appointment.id}`);
      socket.onopen = () => send({ token });
      let queue = Promise.resolve();      // handle messages strictly in order
      socket.onmessage = (e) => { queue = queue.then(() => handle(JSON.parse(e.data))).catch(() => !closed && setError("The call could not be connected. Leave and join again.")); };
      socket.onclose = (e) => { if (!closed) setError(e.code === 4409 ? "You joined this call in another window." : "You cannot join this call now, or the connection was lost."); };
    })().catch((e) => !closed && setError(e.message));
    return () => { closed = true; socket?.close(); peer?.close(); media.current?.getTracks().forEach((t) => t.stop()); media.current = null; };
  }, [appointment.id, token]);

  const toggle = (kind) => {
    media.current?.getTracks().filter((t) => t.kind === kind).forEach((t) => { t.enabled = !on[kind]; });
    setOn({ ...on, [kind]: !on[kind] });
  };
  return <Card title={`Video consultation about ${appointment.baby_name}`} note={state}>
    <Problem text={error} />
    <div className="call"><video ref={theirs} autoPlay playsInline aria-label="Other person" /><video ref={mine} className="self" autoPlay playsInline muted aria-label="You" /></div>
    <div className="button-row"><button className="secondary-button" onClick={() => toggle("audio")}>{on.audio ? "Mute" : "Unmute"}</button><button className="secondary-button" onClick={() => toggle("video")}>{on.video ? "Camera off" : "Camera on"}</button><button className="primary-button compact danger" onClick={onClose}>Leave call</button></div>
    <p className="muted">The call is not recorded. Only its start and end times are saved.</p>
  </Card>;
}
