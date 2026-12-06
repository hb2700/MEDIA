import { useEffect } from 'react';
import { useStore } from './lib/store';
import { go, useRoute } from './components/ui';
import { IChart, IChat, ICalendar, IHome, IUser } from './components/Icons';
import Onboarding from './screens/Onboarding';
import Assessment from './screens/Assessment';
import Home from './screens/Home';
import Program from './screens/Program';
import SessionDetail from './screens/SessionDetail';
import LogSession from './screens/LogSession';
import Progress from './screens/Progress';
import ActivityDetail from './screens/ActivityDetail';
import Coach from './screens/Coach';
import Profile from './screens/Profile';
import Import from './screens/Import';
import Garmin from './screens/Garmin';
import Race from './screens/Race';

const TABS = [
  { k: 'home', l: 'Accueil', I: IHome },
  { k: 'program', l: 'Programme', I: ICalendar },
  { k: 'progress', l: 'Progression', I: IChart },
  { k: 'coach', l: 'Coach', I: IChat },
  { k: 'profile', l: 'Profil', I: IUser },
] as const;

// écrans qui affichent la barre d'onglets
const TAB_ROOTS = new Set(['home', 'program', 'progress', 'coach', 'profile']);

export default function App() {
  const { ready, data, toast } = useStore();
  const raw = useRoute();
  // « activity/abc?new=1 » → segments propres + drapeau
  const last = raw[raw.length - 1] ?? '';
  const [lastClean, query] = last.split('?');
  const route = [...raw.slice(0, -1), lastClean];
  const fresh = (query ?? '').includes('new=1');
  const onboarded = data.settings.onboarded && !!data.profile;

  useEffect(() => {
    if (ready && !onboarded && route[0] !== 'onboarding') go('onboarding');
    if (ready && onboarded && route[0] === 'onboarding') go('home');
  }, [ready, onboarded, route[0]]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready)
    return (
      <div className="splash">
        <div className="loader" />
      </div>
    );
  if (!onboarded) return <Onboarding />;

  const [r0, r1, r2] = route;
  let screen: React.ReactNode;
  switch (r0) {
    case 'program':
      screen = <Program />;
      break;
    case 'session':
      screen = <SessionDetail id={r1} />;
      break;
    case 'log':
      screen = r1 === 'edit' ? <LogSession key={r2} activityId={r2} /> : <LogSession key={r1 ?? 'free'} sessionId={r1} />;
      break;
    case 'progress':
      screen = <Progress />;
      break;
    case 'activity':
      screen = <ActivityDetail id={r1} fresh={fresh} />;
      break;
    case 'coach':
      screen = <Coach />;
      break;
    case 'profile':
      screen = <Profile key={r1 ?? 'root'} section={r1} />;
      break;
    case 'import':
      screen = <Import />;
      break;
    case 'garmin':
      screen = <Garmin />;
      break;
    case 'race':
      screen = <Race />;
      break;
    case 'assessment':
      screen = <Assessment />;
      break;
    default:
      screen = <Home />;
  }
  const showTabs = TAB_ROOTS.has(r0 ?? 'home') && !r1;
  const activeTab = TAB_ROOTS.has(r0) ? r0 : 'home';

  return (
    <>
      <main key={route.join('/')}>{screen}</main>
      {showTabs && (
        <div className="tabbar">
          <nav>
            {TABS.map(({ k, l, I }) => (
              <a key={k} href={`#/${k}`} className={activeTab === k ? 'on' : ''}>
                <I size={22} />
                {l}
              </a>
            ))}
          </nav>
        </div>
      )}
      {toast && (
        <div className="toast" role="status" style={showTabs ? undefined : { bottom: 'calc(var(--safe-b) + 90px)' }}>
          {toast}
        </div>
      )}
    </>
  );
}
