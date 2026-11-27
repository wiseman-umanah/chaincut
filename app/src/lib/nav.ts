import type { useRouter } from 'expo-router';
type Router = ReturnType<typeof useRouter>;
import { getState, setState } from '../state/store';

/** Begin the new-project flow. Resumes an existing draft (survives restarts) if there is one. */
export function startNewProject(router: Router) {
  const d = getState().draft;
  if (d.name || d.clips.length) { router.push('/new'); return; }
  setState({});
  router.push('/new');
}
