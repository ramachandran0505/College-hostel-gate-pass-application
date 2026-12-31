import { Redirect } from 'expo-router';

export default function GuardIndexRedirect() {
  return <Redirect href="/(guard)/scan" />;
}
