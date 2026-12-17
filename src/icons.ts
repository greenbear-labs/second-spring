// Tiny pixel-art icons, drawn from text maps so they stay crisp and cost no image files.

const PALETTE: Record<string, string> = {
  k: '#1a1222', // outline
  y: '#e3a55c', // ochre
  o: '#b8693a', // rust
  w: '#fff6e0', // highlight
  g: '#8d8aa6', // steel
  s: '#5b5878', // dark steel
  d: '#c9925a', // dust
  e: '#7a4a2e', // dark dust
  b: '#62b6ff', // air blue
  c: '#c8ecff', // pale blue
  n: '#86d67f', // green
  m: '#3f8f4a', // dark green
  r: '#ff6b6b', // red light
};

const SPRITES: Record<string, string[]> = {
  hand: [
    '............',
    '......kkkk..',
    '.....kyyyyk.',
    '....kyywyyk.',
    '....kyyyyok.',
    '...kkyyyok..',
    '..ksk.kkk...',
    '.ksk........',
    'ksk..d......',
    'kk..d.d.....',
    '...d.d.d....',
    '............',
  ],
  crawler: [
    '............',
    '.....kk.....',
    '....kgk.....',
    '...kkkkkk...',
    '..kyywyyyk..',
    '.kyyyyyyyok.',
    '.kooooooook.',
    'kkkkkkkkkkkk',
    'ksgkksgkksgk',
    '.kk..kk..kk.',
    'd.d.d..d.d.d',
    '............',
  ],
  cyclone: [
    '.dddddddddd.',
    '..eddddddd..',
    '...ddd.ddd..',
    '....ddddd...',
    '....eddd....',
    '.....ddd....',
    '....ddd.....',
    '.....dd.....',
    '......dd....',
    '.....d......',
    '....kkkk....',
    '...kssssk...',
  ],
  sweeper: [
    '............',
    '....kkkk....',
    '..kkooook...',
    '.kooyyoook..',
    'gggggggggggg',
    'kooooooyooks',
    '.koooooooks.',
    '..kooooook..',
    '...kkkkkk...',
    '.........w..',
    '........www.',
    '.........w..',
  ],
  pod: [
    '.....c......',
    '...c...c....',
    '.....c..c...',
    '....kkkk....',
    '...kbbbck...',
    '..kbbcbbbk..',
    '..kbbbbbbk..',
    '..kbbbbbbk..',
    '..kgggggkk..',
    '..ksrsssk...',
    '..kkkkkkk...',
    '............',
  ],
  algae: [
    '....n..n....',
    '...n.n...n..',
    '..kkkkkkkk..',
    '..kmnmnnmk..',
    '..knnmnnnk..',
    '..kmnnnmnk..',
    '..knmnnnmk..',
    '..knnnmnnk..',
    '..kmnnnnmk..',
    '..kkkkkkkk..',
    '..ks....sk..',
    '............',
  ],
  tower: [
    '...c..c.....',
    '....cc..c...',
    '.....kk.....',
    '....kggk....',
    '....kgsk....',
    '....kggk....',
    '...kgggsk...',
    '...kgrgsk...',
    '...kgggsk...',
    '..kggggssk..',
    '..kggggssk..',
    '.kkkkkkkkkk.',
  ],
  comet: [
    '...........w',
    '.........cwc',
    '........cbc.',
    '.......cbc..',
    '......cbc...',
    '....kcbc....',
    '...kcwck....',
    '..kcwwcck...',
    '..kcwccbk...',
    '...kccbk....',
    '....kkk.....',
    '............',
  ],
};

const cache: Record<string, string> = {};

/** Pictures rendered from the 3D models replace the pixel sprites when available. */
export function setIcons(pics: Record<string, string>) { Object.assign(cache, pics); }

export function icon(id: string): string {
  if (cache[id]) return cache[id];
  const rows = SPRITES[id];
  if (!rows) return '';
  const c = document.createElement('canvas');
  c.width = c.height = 12;
  const g = c.getContext('2d')!;
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    const col = PALETTE[ch];
    if (col) { g.fillStyle = col; g.fillRect(x, y, 1, 1); }
  }));
  return (cache[id] = c.toDataURL());
}
