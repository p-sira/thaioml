import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import ProfileBadges from '@/app/user/[username]/ProfileBadges'

test('specialist supersedes MD and coexists with the administrator badge and contextual tooltip', async () => {
  render(<ProfileBadges credentials={{ verifiedMD: true, specialties: ['Cardiology', 'Internal medicine'] }} isAdmin />)
  expect(screen.queryByRole('img', { name: 'Verified MD' })).toBeNull()
  const specialist = screen.getByRole('img', { name: 'Board-certified specialist' })
  expect(screen.getByRole('img', { name: 'ThaiOML admin' })).toBeTruthy()
  expect(screen.getByText('Cardiology · Internal medicine')).toBeTruthy()
  expect(specialist.tabIndex).toBe(0)
  fireEvent.focus(specialist)
  const tooltip = await screen.findByRole('tooltip')
  expect(tooltip.textContent).toContain('Cardiology; Internal medicine')
  expect(tooltip.textContent).toContain('medical degree')
  expect(tooltip.getAttribute('data-theme')).toBe('profile-badge')
  expect(specialist.getAttribute('aria-describedby')).toBeTruthy()
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull())
})

test('verified MD appears when no board certification is verified', () => {
  render(<ProfileBadges credentials={{ verifiedMD: true, specialties: [] }} isAdmin={false} />)
  expect(screen.getByRole('img', { name: 'Verified MD' })).toBeTruthy()
  expect(screen.queryByRole('img', { name: 'Board-certified specialist' })).toBeNull()
})

test('admin role alone does not imply medical credentials', () => {
  render(<ProfileBadges credentials={{ verifiedMD: false, specialties: [] }} isAdmin />)
  expect(screen.getByRole('img', { name: 'ThaiOML admin' })).toBeTruthy()
  expect(screen.queryByRole('img', { name: 'Verified MD' })).toBeNull()
  expect(screen.queryByRole('img', { name: 'Board-certified specialist' })).toBeNull()
})

test.each([
  ['editor_in_chief', 'Editor-in-chief'],
  ['division_editor', 'Division editor'],
  ['section_editor', 'Section editor'],
])('shows the %s role on a profile without medical credentials', async (role, label) => {
  render(<ProfileBadges credentials={{ verifiedMD: false, specialties: [] }} isAdmin={false} roles={[role]} />)
  const badge = screen.getByRole('img', { name: label })
  expect(badge.textContent).toBe('')
  fireEvent.focus(badge)
  expect((await screen.findByRole('tooltip')).textContent).toBe(label)
})
