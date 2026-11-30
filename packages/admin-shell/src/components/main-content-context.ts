// Only an admin frame gives its Page a skip target; standalone views keep their own landmarks.
import { createContext } from 'react';

export const MainContentContext = createContext(false);
