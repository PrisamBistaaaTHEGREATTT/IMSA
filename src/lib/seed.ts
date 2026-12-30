import type { Link, Thought, UniverseData } from '../types';

function daysAgo(now: Date, days: number): string {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Sample universe: four loose constellations (knowledge tools, space,
 * Himalayan climate sensing, playful systems) with deliberate cross-links and
 * a few unlinked loose pairs so the Collision Engine has something to find.
 */
export function seedUniverse(now = new Date()): UniverseData {
  const t = (
    id: string,
    title: string,
    kind: Thought['kind'],
    tags: string[],
    intensity: number,
    createdDaysAgo: number,
    body: string,
  ): Thought => ({
    id,
    title,
    kind,
    tags,
    intensity,
    body,
    createdAt: daysAgo(now, createdDaysAgo),
    updatedAt: daysAgo(now, Math.max(0, createdDaysAgo - 1)),
  });

  const thoughts: Thought[] = [
    t('seed-imsa', 'IMSA: a universe for thoughts', 'project', ['knowledge', 'visualisation', 'tools'], 5, 6,
      'Notes should live in space, not folders. Every thought becomes a glowing node; relationships become visible structure. The map itself should suggest ideas I have not had yet.'),
    t('seed-second-brain', 'Why folders kill ideas', 'thought', ['knowledge', 'memory', 'tools'], 4, 12,
      'A folder forces one home per note, but ideas have many homes. Knowledge grows through connections and memory of context, not tidy categories. Search finds what I remember; a graph shows what I forgot.'),
    t('seed-spaced', 'Spaced repetition for curiosity', 'idea', ['memory', 'learning', 'knowledge'], 3, 9,
      'Resurface old thoughts on a forgetting curve, but optimise for curiosity instead of recall. A thought that returns at the right moment collides with whatever I am building now.'),
    t('seed-collision', 'Collisions beat brainstorming', 'discovery', ['creativity', 'knowledge', 'ideas'], 4, 4,
      'The best ideas came from forcing two unrelated notes together, not from staring at a blank page. Loose similarity is the sweet spot: shared vocabulary, different worlds.'),
    t('seed-orbit', 'Orbital mechanics intuition', 'discovery', ['space', 'physics', 'orbits'], 4, 15,
      'To catch up in orbit you slow down and drop lower. Every rendezvous is a lesson in patience: change your energy, let geometry do the travelling.'),
    t('seed-light-delay', 'Designing for light delay', 'question', ['space', 'communication', 'systems'], 3, 11,
      'How do you hold a conversation with a 22-minute light delay to Mars? Interfaces for deep space must embrace asynchronous messages, prediction and graceful uncertainty.'),
    t('seed-telescope', 'A telescope made of patience', 'thought', ['space', 'astronomy', 'signal'], 3, 20,
      'Radio astronomy is mostly waiting and filtering noise until a faint signal stands up. Most discovery is signal processing plus stubbornness.'),
    t('seed-glacier', 'Glacier melt early warning', 'project', ['climate', 'sensors', 'himalaya'], 5, 7,
      'Cheap temperature and humidity sensors near Himalayan glaciers could warn downstream villages about melt surges days earlier. The hard part is power, connectivity and trust, not the sensor.'),
    t('seed-monsoon', 'Reading the monsoon', 'discovery', ['climate', 'weather', 'himalaya'], 3, 18,
      'Monsoon onset is a pattern of pressure, wind and moisture arriving together. Local weather stations reveal microclimates that satellite models smooth away.'),
    t('seed-sensor-mesh', 'Community sensor mesh', 'idea', ['sensors', 'climate', 'community'], 4, 5,
      'Schools host small weather stations; students maintain them and learn data literacy. A mesh of community sensors beats one perfect instrument nobody owns.'),
    t('seed-island-game', 'Procedural island driving', 'project', ['games', 'procedural', 'islands'], 4, 8,
      'A new island every day from a seed: winding mountain roads, hard shortcuts, a ghost to chase. Procedural generation plus daily ritual equals a game that renews itself.'),
    t('seed-generative-music', 'Generative music from weather', 'idea', ['music', 'generative', 'weather'], 3, 3,
      'Map live weather data to harmony: pressure becomes tempo, rainfall becomes texture. A city could hear its own climate as a slow ambient composition.'),
    t('seed-premium-ui', 'Premium is subtraction', 'thought', ['design', 'ui', 'craft'], 4, 10,
      'Premium interfaces are not decorated; they are edited. Fine lines, honest spacing, real data. Every element that survives must earn its place twice.'),
    t('seed-ghost-racer', 'Racing your past self', 'discovery', ['games', 'racing', 'ghost'], 3, 14,
      'A ghost racer turns memory into an opponent. You compete against who you were yesterday, which is the fairest and cruellest matchmaking ever designed.'),
    t('seed-language', 'Language shapes the map', 'question', ['language', 'knowledge', 'memory'], 3, 16,
      'Does the language I think in change which connections I notice? Nepali, English and code each carve the same ideas at different joints.'),
    t('seed-signal-noise', 'Signal, noise, and attention', 'thought', ['signal', 'attention', 'systems'], 4, 2,
      'Attention is a filter tuned by interest. The same data stream is noise to one person and signal to another; tools should help tune the filter, not just amplify the stream.'),
  ];

  const l = (id: string, sourceId: string, targetId: string, label: string): Link => ({
    id,
    sourceId,
    targetId,
    label,
    createdAt: daysAgo(now, 1),
  });

  const links: Link[] = [
    l('seed-l1', 'seed-imsa', 'seed-second-brain', 'motivated by'),
    l('seed-l2', 'seed-imsa', 'seed-collision', 'implements'),
    l('seed-l3', 'seed-second-brain', 'seed-spaced', 'extends'),
    l('seed-l4', 'seed-orbit', 'seed-light-delay', 'constrains'),
    l('seed-l5', 'seed-telescope', 'seed-signal-noise', 'exemplifies'),
    l('seed-l6', 'seed-glacier', 'seed-sensor-mesh', 'depends on'),
    l('seed-l7', 'seed-glacier', 'seed-monsoon', 'informed by'),
    l('seed-l8', 'seed-sensor-mesh', 'seed-monsoon', 'measures'),
    l('seed-l9', 'seed-island-game', 'seed-ghost-racer', 'features'),
    l('seed-l10', 'seed-island-game', 'seed-premium-ui', 'aspires to'),
    l('seed-l11', 'seed-generative-music', 'seed-monsoon', 'listens to'),
    l('seed-l12', 'seed-language', 'seed-second-brain', 'questions'),
    l('seed-l13', 'seed-imsa', 'seed-premium-ui', 'designed by'),
    l('seed-l14', 'seed-spaced', 'seed-ghost-racer', 'rhymes with'),
  ];

  return { thoughts, links };
}
