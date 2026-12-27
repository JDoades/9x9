import { generate, generatePractice } from './engine.js';
self.onmessage = async ({ data: { id, job, args } }) => {
  const result = job === 'scan' ? (await import('./scan.js')).scan(args) : job === 'practice' ? generatePractice(args) : generate(args);
  self.postMessage({ id, result });
};
