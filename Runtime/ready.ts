import { writeFileSync } from 'node:fs';

export interface Parent {
    readonly send?: ((message: string) => unknown) | undefined;
}

export const readySignal = (file: string | undefined, parent: Parent = process): Parent =>
    file === undefined
        ? parent
        : {
              send: (message) => {
                  writeFileSync(file, message);
                  return parent.send?.(message);
              },
          };
