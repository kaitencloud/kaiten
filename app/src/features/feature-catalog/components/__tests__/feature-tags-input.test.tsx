import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, useState } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { FeatureTagsInput } from '../form/feature-tags-input';

useBillingTexts();

type HarnessProps = {
  children?: ReactNode;
  initial?: string[];
  onChange?: (tags: string[]) => void;
  onTextChange?: (text: string) => void;
  suggestions?: string[];
};

// The input as a field holds it: the tags are the field's, and it names the input.
function Harness({
  children,
  initial = [],
  onChange,
  onTextChange,
  suggestions,
}: HarnessProps) {
  const [tags, setTags] = useState(initial);

  return (
    <div>
      <label htmlFor="tags">Tags</label>
      <FeatureTagsInput
        id="tags"
        onChange={(next) => {
          setTags(next);
          onChange?.(next);
        }}
        onTextChange={onTextChange}
        suggestions={suggestions}
        value={tags}
      />
      <output data-testid="tags">{JSON.stringify(tags)}</output>
      {children}
    </div>
  );
}

const input = () => screen.getByRole('combobox', { name: 'Tags' });
const held = () => JSON.parse(screen.getByTestId('tags').textContent ?? '[]');
const chipNames = () =>
  screen
    .queryAllByRole('button', { name: /^Remove / })
    .map((button) => button.getAttribute('aria-label')?.replace('Remove ', ''));
const refusal = () => screen.queryByTestId('feature-tag-refusal');

const tagsNamed = (count: number) =>
  Array.from({ length: count }, (_, index) => `tag-${index + 1}`);

describe('adding a tag', () => {
  it('adds what is typed when Enter is pressed, and empties the input', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(input(), 'export{Enter}');

    expect(held()).toEqual(['export']);
    expect(chipNames()).toEqual(['export']);
    expect(input()).toHaveValue('');
    expect(refusal()).toBeNull();
  });

  it('adds what is before a comma, as it is typed, and goes on with what follows', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(input(), 'beta,security,reporting');

    expect(held()).toEqual(['beta', 'security']);
    expect(input()).toHaveValue('reporting');
  });

  it('adds every tag of a text pasted with commas in it', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(input());
    await user.paste('beta, security,  reporting,');

    expect(held()).toEqual(['beta', 'security', 'reporting']);
    expect(input()).toHaveValue('');
  });

  it('puts it in lowercase and trims it', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(input(), '  API ,Beta-Program{Enter}');

    expect(held()).toEqual(['api', 'beta-program']);
  });

  it('adds nothing for blanks, and says nothing', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(input(), '   {Enter}, ,');

    expect(held()).toEqual([]);
    expect(refusal()).toBeNull();
  });

  it('keeps the order the tags were added in', async () => {
    const user = userEvent.setup();
    render(<Harness initial={['zeta']} />);

    await user.type(input(), 'alpha{Enter}mid{Enter}');

    expect(held()).toEqual(['zeta', 'alpha', 'mid']);
  });

  it('adds a tag left typed when the focus leaves, so that sending the form does not lose it', async () => {
    const user = userEvent.setup();
    render(
      <Harness>
        <button type="button">Save</button>
      </Harness>,
    );

    await user.type(input(), 'beta');
    await user.tab();

    expect(held()).toEqual(['beta']);
    expect(input()).toHaveValue('');
  });
});

describe('a tag that is refused', () => {
  it('stays in the input, with its reason under it, when it is not made of words joined by hyphens', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(input(), 'Bad Tag{Enter}');

    expect(held()).toEqual([]);
    expect(input()).toHaveValue('Bad Tag');
    expect(refusal()).toHaveTextContent(
      '“bad tag” is not a valid tag. Use lowercase letters and digits, with single hyphens between words.',
    );
    expect(refusal()).toHaveAttribute('role', 'alert');
    expect(input()).toHaveAttribute('aria-invalid', 'true');
    expect(input().getAttribute('aria-describedby')).toContain(
      refusal()?.id as string,
    );
  });

  it.each(['under_score', '-lead', 'trail-', 'double--hyphen', 'tag!', 'é'])(
    'does not add %j',
    async (typed) => {
      const user = userEvent.setup();
      render(<Harness />);

      await user.type(input(), `${typed}{Enter}`);

      expect(held()).toEqual([]);
      expect(refusal()).toHaveTextContent('is not a valid tag');
    },
  );

  it('says a tag is too long when it has more than fifty characters, and takes one of fifty', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(input(), `${'a'.repeat(51)}{Enter}`);

    expect(held()).toEqual([]);
    expect(refusal()).toHaveTextContent('A tag has at most 50 characters.');

    await user.clear(input());
    await user.type(input(), `${'a'.repeat(50)}{Enter}`);

    expect(held()).toEqual(['a'.repeat(50)]);
    expect(refusal()).toBeNull();
  });

  it('says a tag is there already, in whatever case it was typed, and does not add it twice', async () => {
    const user = userEvent.setup();
    render(<Harness initial={['beta']} />);

    await user.type(input(), 'BETA{Enter}');

    expect(held()).toEqual(['beta']);
    expect(refusal()).toHaveTextContent('“beta” is already there.');
    expect(input()).toHaveValue('BETA');
  });

  it('takes the twentieth tag and refuses the twenty-first, saying the Feature has at most twenty', async () => {
    const user = userEvent.setup();
    render(<Harness initial={tagsNamed(19)} />);

    await user.type(input(), 'twentieth{Enter}');

    expect(held()).toHaveLength(20);
    expect(refusal()).toBeNull();

    await user.type(input(), 'twenty-first{Enter}');

    expect(held()).toHaveLength(20);
    expect(held()).not.toContain('twenty-first');
    expect(refusal()).toHaveTextContent('A feature has at most 20 tags.');
    expect(input()).toHaveValue('twenty-first');
  });

  it('refuses the twenty-first by a comma as well', async () => {
    const user = userEvent.setup();
    render(<Harness initial={tagsNamed(20)} />);

    await user.type(input(), 'one-more,');

    expect(held()).toHaveLength(20);
    expect(refusal()).toHaveTextContent('A feature has at most 20 tags.');
    // What was refused stays to be seen, without its comma.
    expect(input()).toHaveValue('one-more');
  });

  it('keeps what was refused and adds what came before it, when several came at once', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(input());
    await user.paste('beta,Bad Tag,security,');

    expect(held()).toEqual(['beta']);
    expect(refusal()).toHaveTextContent('“bad tag” is not a valid tag');
    expect(input()).toHaveValue('Bad Tag,security');
  });

  it('takes its reason back as soon as the text changes, and the invalid mark with it', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(input(), 'Bad Tag{Enter}');
    expect(refusal()).not.toBeNull();

    await user.type(input(), '{Backspace}');

    expect(refusal()).toBeNull();
    expect(input()).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('takes its reason back once the tag is mended and added', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(input(), 'bad tag{Enter}');
    await user.clear(input());
    await user.type(input(), 'bad-tag{Enter}');

    expect(held()).toEqual(['bad-tag']);
    expect(refusal()).toBeNull();
  });

  it('keeps a refused tag in the input when the focus leaves, and says why', async () => {
    const user = userEvent.setup();
    render(
      <Harness>
        <button type="button">Save</button>
      </Harness>,
    );

    await user.type(input(), 'not valid');
    await user.tab();

    expect(held()).toEqual([]);
    expect(input()).toHaveValue('not valid');
    expect(refusal()).toHaveTextContent('is not a valid tag');
  });
});

describe('taking a tag back', () => {
  it('takes it back with its own button, which names it', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial={['alpha', 'beta', 'gamma']} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: 'Remove beta' }));

    expect(held()).toEqual(['alpha', 'gamma']);
    expect(onChange).toHaveBeenLastCalledWith(['alpha', 'gamma']);
    expect(chipNames()).toEqual(['alpha', 'gamma']);
  });

  it('gives a name to the button of each of the tags', () => {
    render(<Harness initial={['alpha', 'beta']} />);

    expect(screen.getByRole('button', { name: 'Remove alpha' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Remove beta' })).toBeVisible();
  });

  it('takes the last one back when Backspace is pressed in an empty input, one at a time', async () => {
    const user = userEvent.setup();
    render(<Harness initial={['alpha', 'beta', 'gamma']} />);

    await user.click(input());
    await user.keyboard('{Backspace}');
    expect(held()).toEqual(['alpha', 'beta']);

    await user.keyboard('{Backspace}');
    expect(held()).toEqual(['alpha']);
  });

  it('erases a character, and takes no tag back, when Backspace is pressed in a text', async () => {
    const user = userEvent.setup();
    render(<Harness initial={['alpha']} />);

    await user.type(input(), 'be{Backspace}');

    expect(held()).toEqual(['alpha']);
    expect(input()).toHaveValue('b');
  });

  it('makes room again once a tag is taken back from a full list', async () => {
    const user = userEvent.setup();
    render(<Harness initial={tagsNamed(20)} />);

    await user.type(input(), 'extra{Enter}');
    expect(refusal()).toHaveTextContent('at most 20 tags');

    await user.click(screen.getByRole('button', { name: 'Remove tag-20' }));
    expect(refusal()).toBeNull();
    await user.clear(input());
    await user.type(input(), 'extra{Enter}');

    expect(held()).toHaveLength(20);
    expect(held()).toContain('extra');
  });

  it('keeps every tag when Escape is pressed in the input with its list closed', async () => {
    const user = userEvent.setup();
    render(<Harness initial={['alpha', 'beta']} />);

    await user.click(input());
    await user.keyboard('{Escape}');

    expect(held()).toEqual(['alpha', 'beta']);
  });
});

describe('the tags of other Features, offered while a tag is typed', () => {
  const SUGGESTIONS = ['export', 'reporting', 'security'];

  it('lists the ones that match what is typed, and picks one when it is clicked', async () => {
    const user = userEvent.setup();
    render(<Harness suggestions={SUGGESTIONS} />);

    await user.type(input(), 'rep');
    const options = await screen.findAllByRole('option');

    expect(options.map((option) => option.textContent)).toEqual(['reporting']);

    await user.click(options[0] as HTMLElement);

    expect(held()).toEqual(['reporting']);
    expect(input()).toHaveValue('');
  });

  it('lists them all when the input is opened with nothing typed', async () => {
    const user = userEvent.setup();
    render(<Harness suggestions={SUGGESTIONS} />);

    await user.click(input());
    const list = await screen.findByRole('listbox');

    expect(
      within(list)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(SUGGESTIONS);
  });

  it('does not offer a tag the Feature carries already', async () => {
    const user = userEvent.setup();
    render(<Harness initial={['export']} suggestions={SUGGESTIONS} />);

    await user.click(input());
    const list = await screen.findByRole('listbox');

    expect(
      within(list)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['reporting', 'security']);
  });

  it('picks the one the person moved to with the arrows when Enter is pressed, and not what is typed', async () => {
    const user = userEvent.setup();
    render(<Harness suggestions={SUGGESTIONS} />);

    await user.type(input(), 'r');
    await screen.findAllByRole('option');
    await user.keyboard('{ArrowDown}{Enter}');

    expect(held()).toEqual(['export']);
  });

  it('adds what is typed when Enter is pressed and no suggestion was moved to, even if one matches', async () => {
    const user = userEvent.setup();
    render(<Harness suggestions={SUGGESTIONS} />);

    await user.type(input(), 'rep');
    await screen.findAllByRole('option');
    await user.keyboard('{Enter}');

    expect(held()).toEqual(['rep']);
  });

  it('offers nothing, and opens no list, when nothing matches or nothing was given', async () => {
    const user = userEvent.setup();
    render(<Harness suggestions={SUGGESTIONS} />);

    await user.type(input(), 'zzz');

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(screen.queryAllByRole('option')).toEqual([]);
  });

  it('refuses a suggestion when the Feature already carries twenty tags', async () => {
    const user = userEvent.setup();
    render(<Harness initial={tagsNamed(20)} suggestions={SUGGESTIONS} />);

    await user.click(input());
    await user.click(await screen.findByRole('option', { name: 'export' }));

    expect(held()).toHaveLength(20);
    expect(refusal()).toHaveTextContent('A feature has at most 20 tags.');
  });
});

describe('the input as a field', () => {
  it('is named by its label, and says what it takes in the placeholder while it holds no tag', () => {
    render(<Harness />);

    expect(input()).toHaveAttribute('placeholder', 'Add a tag');
  });

  it('draws no placeholder once there is a tag, and names the group of tags', () => {
    render(<Harness initial={['alpha']} />);

    expect(input()).not.toHaveAttribute('placeholder');
    expect(screen.getByRole('toolbar', { name: 'Selected tags' })).toBeVisible();
  });

  it('does not submit the form when Enter adds a tag, and does when Enter is pressed with nothing typed', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Harness />
        <button type="submit">Send</button>
      </form>,
    );

    await user.type(input(), 'beta{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(held()).toEqual(['beta']);

    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

// The harness prints the tags in an <output>, which is a status as well.
const status = () =>
  document.querySelector('[data-slot="tags-input-status"]')?.textContent;

describe('what a screen reader is told', () => {
  it('says each tag that is added, with how many there are', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    expect(status()).toBe('');
    await user.type(input(), 'solo{Enter}');
    expect(status()).toBe('Added solo. 1 tag in all.');

    await user.type(input(), 'duo,');
    expect(status()).toBe('Added duo. 2 tags in all.');
  });

  it('says every tag of a run that was pasted, and a suggestion that was picked', async () => {
    const user = userEvent.setup();
    render(<Harness suggestions={['security']} />);

    await user.click(input());
    await user.paste('beta,reporting,');
    expect(status()).toBe('Added beta, reporting. 2 tags in all.');

    await user.type(input(), 'sec');
    await user.click(await screen.findByRole('option', { name: 'security' }));
    expect(status()).toBe('Added security. 3 tags in all.');
  });

  it('says a tag that is taken back, by its button and by Backspace, and how many are left', async () => {
    const user = userEvent.setup();
    render(<Harness initial={['alpha', 'beta', 'gamma']} />);

    await user.click(screen.getByRole('button', { name: 'Remove beta' }));
    expect(status()).toBe('Removed beta. 2 tags left.');

    await user.click(input());
    await user.keyboard('{Backspace}');
    expect(status()).toBe('Removed gamma. 1 tag left.');
  });

  it('says nothing for a tag that is refused: the alert under the input does', async () => {
    const user = userEvent.setup();
    render(<Harness initial={['alpha']} />);

    await user.type(input(), 'alpha{Enter}');

    expect(status()).toBe('');
    expect(refusal()).toHaveTextContent('“alpha” is already there.');
  });
});

describe('what the owner of the form is told of the text', () => {
  it('is what is typed, each time it changes, and nothing once it was added', async () => {
    const user = userEvent.setup();
    const onTextChange = vi.fn();
    render(<Harness onTextChange={onTextChange} />);

    await user.type(input(), 'ab{Enter}');

    expect(onTextChange.mock.calls.map(([text]) => text)).toEqual([
      'a',
      'ab',
      '',
    ]);
  });

  it('is the text that stays when it is refused, which the focus leaving does not take away', async () => {
    const user = userEvent.setup();
    const onTextChange = vi.fn();
    render(<Harness onTextChange={onTextChange} />);

    await user.type(input(), 'Not valid');
    await user.tab();

    expect(onTextChange).toHaveBeenLastCalledWith('Not valid');
  });
});

describe('a refusal at the foot of a panel that scrolls', () => {
  it('is scrolled into view when it appears, and not before', async () => {
    const user = userEvent.setup();
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      render(<Harness />);

      await user.type(input(), 'ok{Enter}');
      expect(scrollIntoView).not.toHaveBeenCalled();

      await user.type(input(), 'Not valid{Enter}');
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    } finally {
      // jsdom has none of its own.
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });
});
