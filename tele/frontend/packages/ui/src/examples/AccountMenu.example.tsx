import { AccountMenu } from '../AccountMenu';

export function AccountMenuExample() {
  return <div className="flex flex-wrap gap-4">
    <AccountMenu name="Nguyễn Minh" email="minh@example.test" role="receptionist" baseUrl="https://dentai.example.test" onLogout={() => {}} />
    <AccountMenu role="admin" baseUrl="https://dentai.example.test" onLogout={() => {}} />
  </div>;
}
