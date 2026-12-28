import type { Problem } from './collide';
import { describeBone } from './names';
import type { Dof, Pose, Rig } from './rig';

/** The slider panel. Calls `changed` with the id of the slider that moved. */
export class Panel {
  private rows = new Map<string, { row: HTMLElement; input: HTMLInputElement; out: HTMLOutputElement; dof: Dof; red: [number, number][] }>();
  private groups = new Map<string, { box: HTMLDetailsElement; flag: HTMLElement }>();
  private sections = new Map<string, HTMLElement>();
  private status = document.querySelector<HTMLElement>('#status')!;

  constructor(private rig: Rig, private pose: Pose, changed: (dof: string) => void) {
    const host = document.querySelector('#joints')!;
    for (const j of rig.joints) {
      let g = this.groups.get(j.group);
      if (!g) {
        const box = document.createElement('details'), sum = document.createElement('summary'), flag = document.createElement('em');
        sum.append(j.group, flag); box.append(sum); box.open = j.group === 'Hind right leg'; host.append(box);
        this.groups.set(j.group, (g = { box, flag }));
      }
      const sec = document.createElement('section'), h = document.createElement('h2');
      h.textContent = j.label; sec.append(h);
      if (j.note) { const p = document.createElement('p'); p.className = 'note'; p.textContent = j.note; sec.append(p); }
      for (const d of rig.dofs.filter((x) => x.joint === j.id)) {
        const row = document.createElement('div'), name = document.createElement('label'), track = document.createElement('div'), input = document.createElement('input'), out = document.createElement('output'), ends = document.createElement('div');
        row.className = 'slider'; row.dataset.dof = d.id; row.style.setProperty('--zero', String(-d.lo / (d.hi - d.lo)));
        input.type = 'range'; input.min = String(d.lo); input.max = String(d.hi); input.step = '1'; input.id = d.id; input.setAttribute('aria-label', `${j.group}, ${j.label}: ${d.label}`);
        name.htmlFor = d.id; name.textContent = d.label; track.className = 'track'; track.append(input);
        ends.className = 'ends'; ends.append(...d.ends.map((t) => Object.assign(document.createElement('span'), { textContent: t })));
        row.append(name, track, out, ends); sec.append(row);
        input.addEventListener('input', () => { this.pose[d.id] = Number(input.value); this.show(); changed(d.id); });
        this.rows.set(d.id, { row, input, out, dof: d, red: [] });
      }
      g.box.append(sec); this.sections.set(j.id, sec);
    }
    this.show();
  }

  /** Copy the pose into the sliders. */
  show() {
    for (const { row, input, out, dof, red } of this.rows.values()) {
      const v = this.pose[dof.id] ?? 0, bad = red.some(([a, b]) => v >= a && v <= b);
      input.value = String(v); out.value = `${Math.round(v)}${dof.unit ?? '°'}`;
      row.classList.toggle('bad', bad);
      input.setAttribute('aria-valuetext', `${Math.round(v)}${dof.unit ?? ' degrees'}${bad ? ', in the red' : ''}`);
    }
    for (const [name, g] of this.groups) {
      const n = this.rig.joints.filter((j) => j.group === name).flatMap((j) => this.rig.dofs.filter((d) => d.joint === j.id)).filter((d) => this.rows.get(d.id)!.row.classList.contains('bad')).length;
      g.flag.textContent = n ? `${n} in the red` : '';
    }
  }
  waiting() { for (const [id, r] of this.rows) if (!id.startsWith('body')) r.row.classList.add('waiting'); }
  band(id: string, red: [number, number][]) {
    const r = this.rows.get(id)!, { lo, hi } = r.dof, pct = (v: number) => `${(((v - lo) / (hi - lo)) * 100).toFixed(2)}%`, stops: string[] = [];
    let at = lo;
    for (const [a, b] of red) { stops.push(`var(--blue) ${pct(at)} ${pct(a)}`, `var(--red) ${pct(a)} ${pct(b)}`); at = b; }
    stops.push(`var(--blue) ${pct(at)} 100%`);
    r.red = red; r.row.classList.remove('waiting'); r.row.dataset.red = JSON.stringify(red);
    r.row.style.setProperty('--band', `linear-gradient(to right, ${stops.join(', ')})`);
    this.show();
  }
  problems(list: Problem[]) {
    const joint = (id: string) => { const j = this.rig.joints.find((x) => x.id === id)!; return j.group === 'Spine' ? j.label : `${j.group.replace(' leg', '')} ${j.label.toLowerCase()}`; };
    const text = list.map((p) => (p.kind === 'apart' ? `${joint(p.joint)} comes apart` : `${describeBone(p.a)} hits ${describeBone(p.b).replace(/^./, (c) => c.toLowerCase())}`));
    const head = document.createElement('strong'), ul = document.createElement('ul');
    this.status.classList.toggle('bad', list.length > 0);
    head.textContent = !list.length ? 'The bones allow this pose' : list.length === 1 ? '1 problem' : `${list.length} problems`;
    for (const t of text.length > 3 ? [...text.slice(0, 2), `and ${text.length - 2} more`] : text) ul.append(Object.assign(document.createElement('li'), { textContent: t }));
    this.status.replaceChildren(head, ul); this.status.title = text.join('\n');
  }
  /** Open and mark the sliders for a joint. */
  reveal(joint: string) {
    this.sections.forEach((s, id) => s.classList.toggle('found', id === joint));
    this.groups.get(this.rig.joints.find((j) => j.id === joint)!.group)!.box.open = true;
    this.sections.get(joint)!.scrollIntoView({ block: 'center' });
  }
}
