// ComfyUI on the person's own PC (or one of his own LAN devices he added): its local API, /prompt, /history/{id}, /view,
// /upload/image (https://docs.comfy.org/development/comfyui-server/api-examples). The desk only talks to a ComfyUI that is
// already there; it installs and downloads nothing. A picture and an edit use the built-in graphs below; video, music and
// speech use a graph the person saved for that kind (ComfyUI's "Save (API)" file) with {{prompt}}, {{seed}}, {{width}},
// {{height}}, {{seconds}}, {{model}} and {{image}} where his words and settings go.
import { fail, httpFail, extOf, sizeOf } from './util.js';

export const COMFY_DEFAULT = 'http://127.0.0.1:8188';

/** The two built-in graphs (ComfyUI's API format). Node ids are ours; class names are ComfyUI's own. */
export const GRAPHS = {
  picture: {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: '{{model}}' } },
    '2': { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}', clip: ['1', 1] } },
    '3': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 1] } },
    '4': { class_type: 'EmptyLatentImage', inputs: { width: '{{width}}', height: '{{height}}', batch_size: 1 } },
    '5': { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0], seed: '{{seed}}', steps: 20, cfg: 7, sampler_name: 'euler', scheduler: 'normal', denoise: 1 } },
    '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    '7': { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'desk' } },
  },
  edit: {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: '{{model}}' } },
    '2': { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}', clip: ['1', 1] } },
    '3': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 1] } },
    '4': { class_type: 'LoadImage', inputs: { image: '{{image}}' } },
    '8': { class_type: 'VAEEncode', inputs: { pixels: ['4', 0], vae: ['1', 2] } },
    '5': { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['8', 0], seed: '{{seed}}', steps: 20, cfg: 7, sampler_name: 'euler', scheduler: 'normal', denoise: 0.6 } },
    '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    '7': { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'desk' } },
  },
};

/** The graph with the person's words and settings put in. A slot that is the whole value keeps its type (numbers stay numbers). */
export function fill(graph, vals) {
  const one = (v) => {
    if (typeof v !== 'string') return Array.isArray(v) ? v.map(one) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, one(x)])) : v;
    const whole = /^\{\{(\w+)\}\}$/.exec(v);
    if (whole) return whole[1] in vals ? vals[whole[1]] : v;
    return v.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vals ? String(vals[k]) : m));
  };
  return one(graph);
}

export default {
  id: 'comfy', name: 'ComfyUI', sendsTo: null, where: 'pc',
  kinds: ['picture', 'edit', 'video', 'music', 'speech'],
  key: null,
  /** The graph for a kind: the person's saved one first, else the built-in one (picture and edit only). */
  graphFor(kind, saved = {}) { return saved[kind] || GRAPHS[kind] || null; },
  /** Checkpoint files ComfyUI can load, for the default model. */
  async checkpoints(io) {
    const r = await io.fetch(io.base + '/object_info/CheckpointLoaderSimple', { signal: io.signal });
    if (!r.ok) return [];
    const j = await r.json().catch(() => ({}));
    return j?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] || [];
  },
  async run(req, io) {
    const graph = this.graphFor(req.kind, io.graphs);
    if (!graph) throw fail(`Save a ComfyUI graph for ${req.kind} first (ComfyUI, Save (API)).`, 'no_graph', { status: 409 });
    let model = req.model;
    if (!model && JSON.stringify(graph).includes('{{model}}')) model = (await this.checkpoints(io))[0];
    if (!model && JSON.stringify(graph).includes('{{model}}')) throw fail('ComfyUI lists no model file. Add one in ComfyUI first.', 'no_model', { status: 409 });
    let image = '';
    const pic = (req.inputs || []).find(x => x.kind === 'picture');
    if (pic) {
      const form = new FormData();
      form.append('image', new Blob([pic.data]), 'desk-input.' + (pic.ext || 'png'));
      form.append('overwrite', 'true');
      const u = await io.fetch(io.base + '/upload/image', { method: 'POST', body: form, signal: io.signal });
      if (!u.ok) throw await httpFail(u, 'ComfyUI');
      image = (await u.json().catch(() => ({}))).name || '';
    }
    const { width, height } = sizeOf(req.size);
    const prompt = fill(graph, { prompt: req.prompt, seed: Math.floor(Math.random() * 2 ** 31), width, height, seconds: req.seconds || 5, model: model || '', image });
    const r = await io.fetch(io.base + '/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt, client_id: 'desk' }), signal: io.signal });
    if (!r.ok) throw await httpFail(r, 'ComfyUI');
    const j = await r.json().catch(() => ({}));
    if (!j.prompt_id) throw fail('ComfyUI did not take the job.', 'provider', { status: 502 });
    return { remote: { promptId: j.prompt_id }, model: model || null };
  },
  async poll(remote, io) {
    const r = await io.fetch(io.base + '/history/' + encodeURIComponent(remote.promptId), { signal: io.signal });
    if (!r.ok) throw await httpFail(r, 'ComfyUI');
    const h = (await r.json().catch(() => ({})))[remote.promptId];
    if (!h) return { done: false };
    if (h.status?.status_str === 'error') throw fail('ComfyUI stopped with an error. Its own window says why.', 'provider', { status: 502 });
    const outs = [];
    for (const node of Object.values(h.outputs || {})) for (const list of [node.images, node.gifs, node.videos, node.audio]) for (const f of list || []) if (f?.filename && f.type !== 'temp') outs.push(f);
    if (!outs.length) return h.status?.completed ? { done: true, files: [] } : { done: false };
    const files = [];
    for (const f of outs) {
      const q = new URLSearchParams({ filename: f.filename, subfolder: f.subfolder || '', type: f.type || 'output' });
      const v = await io.fetch(io.base + '/view?' + q, { signal: io.signal });
      if (!v.ok) throw await httpFail(v, 'ComfyUI');
      files.push({ data: Buffer.from(await v.arrayBuffer()), ext: (/\.(\w+)$/.exec(f.filename)?.[1] || extOf(v.headers.get('content-type'), 'png')).toLowerCase() });
    }
    return { done: true, files };
  },
  async stop(remote, io) {
    try { await io.fetch(io.base + '/queue', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ delete: [remote.promptId] }) }); } catch {}
    // only this job: newer ComfyUI takes the prompt id; an older one that ignores it stops what it is running now
    try { await io.fetch(io.base + '/interrupt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt_id: remote.promptId }) }); } catch {}
  },
};
