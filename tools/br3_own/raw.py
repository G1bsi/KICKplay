# raw.py <ім'я> — чорнова сітка <ім'я>.bin зі старою розгорткою: лише щоб vis.sh побачив, які трикутники видно
import os, subprocess, sys, numpy as np
n = sys.argv[1]; z = dict(np.load(n + '.npz')); z['U2'] = z['U']; np.savez('_' + n + '.npz', **{k: v.astype(np.float32) if v.dtype == np.float64 else v.astype(np.int32) if k == 'I' else v for k, v in z.items() if k in ('P', 'N', 'U2', 'I', 'B', 'M')})
subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mk.mjs'), '_' + n + '.npz', n + '.bin', '1024', '1024', '1'], check=True); [np.full((1024, 1024, 3), 128, np.uint8).tofile(n + e) for e in ('_c.raw', '_n.raw')]
