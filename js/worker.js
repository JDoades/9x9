import { generatePractice } from './engine.js';
import { make } from './boss.js';
self.onmessage = async ({ data: { id, job, args } }) => {
  const result = job === 'scan' ? (await import('./scan.js')).scan(args) : job === 'practice' ? generatePractice(args) : make(args);
  self.postMessage({ id, result });
};
