import { readSessionFiles, type ImportInput } from './sessionManagerData';

self.onmessage = async (event: MessageEvent<ImportInput>) => {
  self.postMessage(await readSessionFiles(event.data));
};
