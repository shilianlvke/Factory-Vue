// 本地市场撮合，对应 src/logic/factory/market.ts 的 matchMarket。
// 只处理非预扣订单；输入输出均为 JSON，避免跨 FFI 传对象图。

priv struct MarketOrderState {
  id : String
  side : String
  material : String
  price : Double
  mut amount : Double
  createdAt : Double
}

priv struct TradeLogState {
  material : String
  units : Double
  price : Double
  fee : Double
}

priv struct StockState {
  material : String
  amount : Double
}

fn market_round2(value : Double) -> Double {
  (value * 100.0).round() / 100.0
}

fn nested_string(root : Json, object_key : String, key : String) -> String {
  if root is Object(obj) {
    match obj.get(object_key) {
      Some(Object(nested)) =>
        match nested.get(key) {
          Some(String(value)) => value
          _ => ""
        }
      _ => ""
    }
  } else {
    ""
  }
}

fn string_array(root : Json, key : String) -> Array[String] {
  let result : Array[String] = []
  if root is Object(obj) {
    match obj.get(key) {
      Some(Array(items)) =>
        for item in items {
          if item is String(text) {
            result.push(text)
          }
        }
      _ => ()
    }
  }
  result
}

fn parse_market_orders(root : Json) -> Array[MarketOrderState] {
  let result : Array[MarketOrderState] = []
  if root is Object(obj) {
    match obj.get("orders") {
      Some(Array(items)) =>
        for item in items {
          result.push({
            id: string_at(item, "id"),
            side: string_at(item, "side"),
            material: string_at(item, "material"),
            price: number_at(item, "price"),
            amount: number_at(item, "amount"),
            createdAt: number_at(item, "createdAt"),
          })
        }
      _ => ()
    }
  }
  result
}

fn build_stock(root : Json, materials : Array[String]) -> Array[StockState] {
  let result : Array[StockState] = []
  for material in materials {
    result.push({ material: material, amount: nested_number(root, "stock", material) })
  }
  result
}

fn stock_amount(stock : Array[StockState], material : String) -> Double {
  for entry in stock {
    if entry.material == material {
      return entry.amount
    }
  }
  0.0
}

fn order_before(orders : Array[MarketOrderState], a : Int, b : Int) -> Int {
  if orders[a].createdAt < orders[b].createdAt {
    -1
  } else if orders[a].createdAt > orders[b].createdAt {
    1
  } else {
    orders[a].id.compare(orders[b].id)
  }
}

#export_name("match_market")
pub fn match_market(input_json : String) -> String {
  let root = @json.parse(input_json) catch {
    _ => return ""
  }
  let materials = string_array(root, "tradableMaterials")
  let orders = parse_market_orders(root)
  let stock = build_stock(root, materials)
  let mut credit = number_at(root, "credit")
  let mut rep = number_at(root, "minersGuildRep")
  let fee_rate = number_at(root, "feeRate")
  let logs : Array[TradeLogState] = []
  let notices : Array[String] = []

  for material in materials {
    let name = nested_string(root, "materialNames", material)
    let buys : Array[Int] = []
    let sells : Array[Int] = []
    for i in 0..<orders.length() {
      if orders[i].material == material {
        if orders[i].side == "buy" {
          buys.push(i)
        } else if orders[i].side == "sell" {
          sells.push(i)
        }
      }
    }
    buys.sort_by(fn(a, b) { order_before(orders, a, b) })
    sells.sort_by(fn(a, b) { order_before(orders, a, b) })

    let mut bi = 0
    let mut si = 0
    let mut filled = false
    let mut last_price = 0.0
    while bi < buys.length() && si < sells.length() {
      let buy_index = buys[bi]
      let sell_index = sells[si]
      let buy_amount = orders[buy_index].amount
      let sell_amount = orders[sell_index].amount
      if buy_amount <= 0.0 {
        bi = bi + 1
        continue
      }
      if sell_amount <= 0.0 {
        si = si + 1
        continue
      }
      if orders[buy_index].price < orders[sell_index].price {
        break
      }

      let units = buy_amount.min(sell_amount)
      let trade_price = if orders[buy_index].createdAt <= orders[sell_index].createdAt {
        orders[buy_index].price
      } else {
        orders[sell_index].price
      }
      let gross = market_round2(trade_price * units)
      let fee = market_round2(gross * fee_rate)

      if credit < gross {
        orders[buy_index].amount = 0.0
        notices.push("买入 " + name + " 失败：星币不足")
        bi = bi + 1
        continue
      }
      if stock_amount(stock, material) < units {
        orders[sell_index].amount = 0.0
        notices.push("卖出 " + name + " 失败：库存不足")
        si = si + 1
        continue
      }

      credit = market_round2(credit - gross)
      credit = market_round2(credit + gross - fee)
      rep = (rep + units / 10000.0).min(1000.0)
      logs.push({ material: material, units: units, price: trade_price, fee: fee })
      orders[buy_index].amount = buy_amount - units
      orders[sell_index].amount = sell_amount - units
      filled = true
      last_price = trade_price
      if orders[buy_index].amount <= 0.0 {
        bi = bi + 1
      }
      if orders[sell_index].amount <= 0.0 {
        si = si + 1
      }
    }

    if filled {
      for index in buys {
        if orders[index].amount <= 0.0 || orders[index].price < last_price {
          continue
        }
        orders[index].amount = 0.0
        notices.push("买入 " + name + " 失败：已被先到的买家买走")
      }
      for index in sells {
        if orders[index].amount <= 0.0 || orders[index].price > last_price {
          continue
        }
        orders[index].amount = 0.0
        notices.push("卖出 " + name + " 失败：已被先到的卖家卖出")
      }
    }
  }

  let order_out : Array[Json] = []
  for order in orders {
    order_out.push({ "id": order.id, "amount": order.amount })
  }
  let log_out : Array[Json] = []
  for log in logs {
    log_out.push({ "material": log.material, "units": log.units, "price": log.price, "fee": log.fee })
  }
  let notice_out : Array[Json] = []
  for notice in notices {
    notice_out.push(Json::string(notice))
  }
  let result : Json = {
    "credit": credit,
    "rep": rep,
    "orders": order_out,
    "logs": log_out,
    "notices": notice_out,
    "stock": [],
  }
  result.stringify()
}
