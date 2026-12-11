import { useRemoteSession } from './hooks/useRemoteSession';
import ConnectScreen from './components/ConnectScreen';
import RemoteScreen from './components/RemoteScreen';

export default function App() {
  const session = useRemoteSession();

  if (session.state === 'connected' && session.remoteStream) {
    return <RemoteScreen session={session} />;
  }
  return <ConnectScreen session={session} />;
}
