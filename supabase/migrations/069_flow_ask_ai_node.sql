-- ============================================================
-- 069: allow the "ask_ai" flow node.
--
-- Adds 'ask_ai' to the flow_nodes.node_type CHECK list. The list is
-- otherwise unchanged from 016_flow_media.sql. Automation steps need no
-- change: automation_steps.step_type has no CHECK constraint.
-- ============================================================

ALTER TABLE flow_nodes
  DROP CONSTRAINT IF EXISTS flow_nodes_node_type_check;

ALTER TABLE flow_nodes
  ADD CONSTRAINT flow_nodes_node_type_check
  CHECK (node_type IN (
    'start',
    'send_buttons',
    'send_list',
    'send_message',
    'send_media',
    'collect_input',
    'condition',
    'set_tag',
    'handoff',
    'http_fetch',
    'ask_ai',
    'end'
  ));
