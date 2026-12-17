import { Redirect } from 'expo-router';

/** Guests have no diary, so the shore is their home. */
export default function Home() {
  return <Redirect href="/shore" />;
}
