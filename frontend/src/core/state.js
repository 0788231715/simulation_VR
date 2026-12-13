// Shared trainer state. One object so every module reads and writes the same values.
import { WEAPONS } from "../data/weapons.js";

export const $ = id => document.getElementById(id);

export const st = {
  w: WEAPONS.ak47,   // selected weapon data
  held: null,        // id of the weapon in hand, or null
  heldModel: null,   // its 3D model
  pos: "standing",
  mode: "arm",
  acked: false,      // safety rules acknowledged
  ammo: 0, rel: 0, cool: 0, shots: 0, hits: 0, score: 0,
  yaw: 0, pitch: 0,
  step: 0, mist: 0, t0: 0, tEnd: 0,
  msg: "", res: "",
  tp: -1, tt: 0,     // Test phase index and time left in it
  wasVR: false, hudT: 0, zoom: false, heldT: 0, moving: false,
};

export const keys = {};

export const name = () => ($("sn").value.trim() || "Soldier").replace(/[<>&"]/g, "");
