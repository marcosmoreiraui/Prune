import Box from 'kitlib/Box';
import OtherBox from 'other/Box';

export function Page() {
  return (
    <div>
      <Box gap={2}>Hi</Box>
      <OtherBox gap={3} />
    </div>
  );
}
