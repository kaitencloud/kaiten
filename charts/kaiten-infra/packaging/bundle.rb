# frozen_string_literal: true

# Keep upstream document bodies intact except where necessary to give managed
# CRDs keep semantics, supply the upstream Helm target namespace, and separate
# Dapr Configuration from its CRD. These are explicit adaptations, not patches
# to controller RBAC, images, CRD schemas or webhook semantics.
require 'yaml'

source, dest = ARGV
seen = {}
primary = {
  'cert-manager.yaml' => 'cert-manager',
  'dapr.yaml' => 'dapr-system',
  'debezium.yaml' => 'debezium-system',
  'cluster-operator.yml' => 'rabbitmq-system',
  'messaging-topology-operator-with-certmanager.yaml' => 'rabbitmq-system',
}

primary.each do |file, namespace|
  basename = File.basename(file, File.extname(file))
  fragments = Hash.new { |hash, key| hash[key] = [] }
  if %w[dapr.yaml debezium.yaml].include?(file)
    fragments[file == 'dapr.yaml' ? 'dapr-crds' : basename] << YAML.dump('apiVersion' => 'v1', 'kind' => 'Namespace',
                                     'metadata' => { 'name' => namespace,
                                                     'annotations' => { 'helm.sh/resource-policy' => 'keep' } }).sub(/\A---\n/, '')
  end
  File.read(File.join(source, file)).split(/^---[ \t]*$/).each do |raw|
    doc = YAML.safe_load(raw, aliases: false)
    next unless doc

    kind = doc.fetch('kind')
    meta = doc.fetch('metadata')
    name = meta.fetch('name')
    next if file == 'messaging-topology-operator-with-certmanager.yaml' && kind == 'Namespace' && name == 'rabbitmq-system'

    stream = kind == 'CustomResourceDefinition' && file == 'dapr.yaml' ? 'dapr-crds' : basename
    changed = false
    if %w[CustomResourceDefinition Namespace].include?(kind)
      annotations = meta['annotations'] ||= {}
      changed = annotations['helm.sh/resource-policy'] != 'keep'
      annotations['helm.sh/resource-policy'] = 'keep'
    end
    if file == 'debezium.yaml' && %w[ServiceAccount Role RoleBinding Service Deployment].include?(kind) && !meta['namespace']
      meta['namespace'] = namespace
      changed = true
    end
    raise "unexpected upstream hook #{kind}/#{name}" if meta.fetch('annotations', {}).key?('helm.sh/hook')

    key = [doc.fetch('apiVersion'), kind, meta['namespace'], name]
    raise "duplicate upstream object #{key.join('/')}" if seen.key?(key)

    seen[key] = true
    fragments[stream] << (changed ? YAML.dump(doc).sub(/\A---\n/, '') : raw.strip + "\n")
  end
  raise "missing bundle #{basename}" if fragments[basename].empty?

  fragments.each do |stream, docs|
    File.write(File.join(dest, "#{stream}.yaml"), "# Derived from #{file}; see upstream/attributions.\n---\n" + docs.join("---\n"))
  end
end
