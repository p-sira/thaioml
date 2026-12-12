import { render, screen, within } from '@testing-library/react'
import ProfileBadges from '@/app/user/[username]/ProfileBadges'

test('medical verification is separate from administrative and editorial roles', () => {
  render(<ProfileBadges credentials={{ verifiedMD: true, specialties: ['Cardiology'] }}
    isAdmin roles={['author', 'reviewer', 'division_editor']} />)
  const roleList = within(screen.getByRole('list', { name: 'Profile roles' }))
  expect(roleList.getAllByRole('listitem').map(label => label.textContent)).toEqual(['ThaiOML admin', 'Division editor'])
  expect(screen.getByText('Board-certified specialist')).toBeTruthy()
  expect(screen.queryByText('Verified MD')).toBeNull()
})

test('verified MD appears when no board certification is verified', () => {
  render(<ProfileBadges credentials={{ verifiedMD: true, specialties: [] }} isAdmin={false} />)
  expect(screen.getByText('Verified MD')).toBeTruthy()
})

test('admin role alone does not imply medical credentials', () => {
  render(<ProfileBadges credentials={{ verifiedMD: false, specialties: [] }} isAdmin />)
  expect(screen.getByRole('listitem').textContent).toBe('ThaiOML admin')
})

test('shows only the highest held editorial role', () => {
  const roles = ['author', 'student_reviewer', 'reviewer', 'editor', 'section_editor', 'division_editor', 'editor_in_chief']
  const labels = ['Author', 'Student reviewer', 'Medical reviewer', 'Editor', 'Section editor', 'Division editor', 'Editor-in-chief']
  const credentials = { verifiedMD: false, specialties: [] }
  const { rerender } = render(<ProfileBadges credentials={credentials} isAdmin={false} />)
  for (const [index, label] of labels.entries()) {
    rerender(<ProfileBadges credentials={credentials} isAdmin={false} roles={roles.slice(0, index + 1)} />)
    expect(screen.getByRole('listitem').textContent).toBe(label)
  }
})
