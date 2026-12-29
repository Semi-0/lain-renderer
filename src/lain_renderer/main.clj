(ns lain-renderer.main
  (:require [clojure.edn :as edn]
            [clojure.java.io :as io]
            [propagators.tui.graph.vijual :as vijual])
  (:import [java.io PushbackReader StringReader]
           [java.nio ByteBuffer]
           [java.nio.charset StandardCharsets]))

(def ^:private max-input-bytes (* 1024 1024))

(def ^:private defaults
  {:stress-node-spacing 1.7
   :stress-iterations 200
   :stress-refine-iterations 200
   :routing :shortest-path
   :arrow-position :end})

(defn- invalid [message]
  (throw (ex-info message {})))

(defn read-request [^java.io.InputStream input]
  (let [data (.readNBytes input (inc max-input-bytes))]
    (when (> (alength data) max-input-bytes)
      (invalid "Input exceeds 1 MiB"))
    (let [text (str (.decode (.newDecoder StandardCharsets/UTF_8) (ByteBuffer/wrap data)))
          eof (Object.)
          read-opts {:eof eof}]
      (with-open [reader (PushbackReader. (StringReader. text))]
        (let [request (edn/read read-opts reader)]
          (when (identical? request eof)
            (invalid "Expected one EDN graph map"))
          (when-not (identical? (edn/read read-opts reader) eof)
            (invalid "Expected only one EDN graph map"))
          request)))))

(defn- valid-node? [node]
  (and (map? node) (string? (:id node)) (string? (:label node))))

(defn- valid-edge? [ids edge]
  (and (vector? edge) (= 2 (count edge)) (every? #(contains? ids %) edge)))

(defn draw [request]
  (when-not (map? request)
    (invalid "Expected an EDN graph map"))
  (let [{:keys [nodes edges options] :or {options {}}} request]
    (when-not (and (vector? nodes) (every? valid-node? nodes))
      (invalid "Nodes must be a vector of maps with string IDs and labels"))
    (when-not (map? options)
      (invalid "Options must be a map"))
    (let [ids (mapv :id nodes)
          id-set (set ids)
          render (case (:layout options)
                   (:stress nil) vijual/draw-stress-directed-graph
                   :force vijual/draw-force-directed-graph
                   :sugiyama vijual/draw-sugiyama-graph
                   (invalid "Layout must be :stress, :force, or :sugiyama"))]
      (when-not (= (count ids) (count id-set))
        (invalid "Node IDs must be unique"))
      (when-not (and (vector? edges) (every? #(valid-edge? id-set %) edges))
        (invalid "Edges must be pairs of declared node IDs"))
      (if (seq nodes)
        (let [index (zipmap ids (map #(keyword (str "n" %)) (range)))
              labels (into {} (map (fn [{:keys [id label]}] [(index id) label])) nodes)
              links (mapv (fn [[from to]] [(index from) (index to)]) edges)]
          (with-out-str (render links labels (merge defaults options))))
        "(empty graph)\n"))))

(defn- draw-file [path]
  (if (or (nil? path) (= "-" path))
    (draw (read-request System/in))
    (with-open [input (io/input-stream path)]
      (draw (read-request input)))))

(defn -main [& args]
  (try
    (when (> (count args) 1)
      (invalid "Usage: lain-renderer [FILE|-]"))
    (let [path (first args)]
      (if (#{"-h" "--help"} path)
        (println "Usage: lain-renderer [FILE|-]")
        (let [output (io/writer System/out :encoding "UTF-8")]
          (.write output ^String (draw-file path))
          (.flush output))))
    (catch Exception error
      (binding [*out* *err*]
        (println (str "lain-renderer: " (ex-message error))))
      (System/exit 1))))
