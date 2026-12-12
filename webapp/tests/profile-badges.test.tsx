import { render, screen } from '@testing-library/react'
import ProfileBadges from '@/app/user/[username]/ProfileBadges'

test('specialist supersedes MD and coexists with the administrator badge', () => {
  render(<ProfileBadges credentials={{ verifiedMD: true, specialties: ['Cardiology', 'Internal medicine'] }} isAdmin />)
  const labels = screen.getAllByRole('listitem')
  expect(labels.map(label => label.textContent)).toEqual(['Board-certified specialist', 'ThaiOML admin'])
  expect(labels.every(label => label.tabIndex === -1)).toBe(true)
})

test('verified MD appears when no board certification is verified', () => {
  render(<ProfileBadges credentials={{ verifiedMD: true, specialties: [] }} isAdmin={false} />)
  expect(screen.getByRole('listitem').textContent).toBe('Verified MD')
})

test('admin role alone does not imply medical credentials', () => {
  render(<ProfileBadges credentials={{ verifiedMD: false, specialties: [] }} isAdmin />)
  expect(screen.getByRole('listitem').textContent).toBe('ThaiOML admin')
})

test.each([
  ['editor_in_chief', 'Editor-in-chief'],
  ['division_editor', 'Division editor'],
  ['section_editor', 'Section editor'],
])('shows the %s role on a profile without medical credentials', (role, label) => {
  render(<ProfileBadges credentials={{ verifiedMD: false, specialties: [] }} isAdmin={false} roles={[role]} />)
  expect(screen.getByRole('listitem').textContent).toBe(label)
})
