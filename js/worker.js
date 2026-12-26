import { generate, generatePractice } from './engine.js';
self.onmessage = ({ data: { id, job, args } }) => {
  self.postMessage({ id, result: job === 'practice' ? generatePractice(args) : generate(args) });
};
