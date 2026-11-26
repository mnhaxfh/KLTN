import { Disclosure } from '../Disclosure';
import { Textarea } from '../Input';

export function DisclosureExample() {
  return <Disclosure label="Thêm mô tả chi tiết">
    <Textarea label="Chi tiết (không bắt buộc)" rows={3} className="text-base" />
  </Disclosure>;
}
