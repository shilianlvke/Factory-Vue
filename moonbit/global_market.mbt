// 服务端全局市场撮合，对应 src/logic/factory/globalMarket.ts 的 matchGlobalMarket。
// 输入输出均为 JSON；TS 只负责把结果写回 World / Player。

priv struct GlobalStockState {
  material : String
  mut amount : Double
}

priv struct GlobalPlayerState {
  id : String
  mut credit : Double
  mut rep : Double
  stock : Array[GlobalStockState]
}

priv struct GlobalOrderState {
  id : String
  owner_id : String
  side : String
  material : String
  price : Double
  mut amount : Double
  createdAt : Double
  expiresAt : Double
  escrow : Bool
}

priv struct GlobalLogState {
  player_id : String
  material : String
  side : String
  units : Double
  price : Double
  fee : Double
}

priv struct GlobalNoticeState {
  player_id : String
  text : String
  kind : String
}

fn bool_at(root : Json, key : String) -> Bool {
  if root is Object(obj) {
    match obj.get(key) {
      Some(True) => true
      _ => false
    }
  } else {
    false
  }
}

fn parse_global_players(root : Json) -> Array[GlobalPlayerState] {
  let result : Array[GlobalPlayerState] = []
  if root is Object(obj) {
    match obj.get("players") {
      Some(Array(items)) =>
        for item in items {
          let stock : Array[GlobalStockState] = []
          if item is Object(player_obj) {
            match player_obj.get("stock") {
              Some(Object(stock_obj)) =>
                for material, value in stock_obj {
                  if value is Number(amount, ..) {
                    stock.push({ material: material, amount: amount })
                  }
                }
              _ => ()
            }
          }
          result.push({
            id: string_at(item, "id"),
            credit: number_at(item, "credit"),
            rep: number_at(item, "minersGuildRep"),
            stock: stock,
          })
        }
      _ => ()
    }
  }
  result
}

fn parse_global_orders(root : Json) -> Array[GlobalOrderState] {
  let result : Array[GlobalOrderState] = []
  if root is Object(obj) {
    match obj.get("orders") {
      Some(Array(items)) =>
        for item in items {
          result.push({
            id: string_at(item, "id"),
            owner_id: string_at(item, "ownerId"),
            side: string_at(item, "side"),
            material: string_at(item, "material"),
            price: number_at(item, "price"),
            amount: number_at(item, "amount"),
            createdAt: number_at(item, "createdAt"),
            expiresAt: number_at(item, "expiresAt"),
            escrow: bool_at(item, "escrow"),
          })
        }
      _ => ()
    }
  }
  result
}

fn player_index(players : Array[GlobalPlayerState], id : String) -> Int {
  let mut index = 0
  while index < players.length() {
    if players[index].id == id {
      return index
    }
    index = index + 1
  }
  -1
}

fn stock_index(player : GlobalPlayerState, material : String) -> Int {
  let mut index = 0
  while index < player.stock.length() {
    if player.stock[index].material == material {
      return index
    }
    index = index + 1
  }
  -1
}

fn player_stock(players : Array[GlobalPlayerState], player : Int, material : String) -> Double {
  let index = stock_index(players[player], material)
  if index >= 0 {
    players[player].stock[index].amount
  } else {
    0.0
  }
}

fn set_player_stock(players : Array[GlobalPlayerState], player : Int, material : String, amount : Double) -> Unit {
  let index = stock_index(players[player], material)
  if index >= 0 {
    players[player].stock[index].amount = amount
  } else {
    players[player].stock.push({ material: material, amount: amount })
  }
}

fn global_order_before(orders : Array[GlobalOrderState], a : Int, b : Int) -> Int {
  if orders[a].createdAt < orders[b].createdAt {
    -1
  } else if orders[a].createdAt > orders[b].createdAt {
    1
  } else {
    orders[a].id.compare(orders[b].id)
  }
}

fn expire_global_orders(
  root : Json,
  players : Array[GlobalPlayerState],
  orders : Array[GlobalOrderState],
  notices : Array[GlobalNoticeState],
  now : Double
) -> Array[GlobalOrderState] {
  let kept : Array[GlobalOrderState] = []
  for order in orders {
    if order.expiresAt <= now {
      let player = player_index(players, order.owner_id)
      if player >= 0 {
        if !order.escrow {
          let name = nested_string(root, "materialNames", order.material)
          let action = if order.side == "buy" { "买入" } else { "卖出" }
          notices.push({
            player_id: order.owner_id,
            text: action + " " + name + " 挂单已过期",
            kind: "expired",
          })
        } else if order.side == "sell" {
          set_player_stock(
            players,
            player,
            order.material,
            player_stock(players, player, order.material) + order.amount,
          )
        } else {
          players[player].credit = market_round2(players[player].credit + order.price * order.amount)
        }
      }
    } else {
      kept.push(order)
    }
  }
  kept
}

#export_name("match_global_market")
pub fn match_global_market(input_json : String) -> String {
  let root = @json.parse(input_json) catch {
    _ => return ""
  }
  let now = number_at(root, "now")
  let materials = string_array(root, "tradableMaterials")
  let players = parse_global_players(root)
  let mut orders = parse_global_orders(root)
  let notices : Array[GlobalNoticeState] = []
  let logs : Array[GlobalLogState] = []
  let mut fills = 0

  orders = expire_global_orders(root, players, orders, notices, now)

  for material in materials {
    let name = nested_string(root, "materialNames", material)
    let buys : Array[Int] = []
    let sells : Array[Int] = []
    for i in 0..<orders.length() {
      if orders[i].material == material && !orders[i].escrow {
        if orders[i].side == "buy" {
          buys.push(i)
        } else if orders[i].side == "sell" {
          sells.push(i)
        }
      }
    }
    buys.sort_by(fn(a, b) { global_order_before(orders, a, b) })
    sells.sort_by(fn(a, b) { global_order_before(orders, a, b) })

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

      let buyer = player_index(players, orders[buy_index].owner_id)
      let seller = player_index(players, orders[sell_index].owner_id)
      if buyer < 0 {
        orders[buy_index].amount = 0.0
        bi = bi + 1
        continue
      }
      if seller < 0 {
        orders[sell_index].amount = 0.0
        si = si + 1
        continue
      }

      let units = buy_amount.min(sell_amount)
      let trade_price = if orders[buy_index].createdAt <= orders[sell_index].createdAt {
        orders[buy_index].price
      } else {
        orders[sell_index].price
      }
      let gross = market_round2(trade_price * units)
      let fee = market_round2(gross * market_fee_rate_double(players[seller].rep))

      if players[buyer].credit < gross {
        orders[buy_index].amount = 0.0
        notices.push({
          player_id: players[buyer].id,
          text: "买入 " + name + " 失败：星币不足",
          kind: "failed",
        })
        bi = bi + 1
        continue
      }
      if player_stock(players, seller, material) < units {
        orders[sell_index].amount = 0.0
        notices.push({
          player_id: players[seller].id,
          text: "卖出 " + name + " 失败：库存不足",
          kind: "failed",
        })
        si = si + 1
        continue
      }

      players[buyer].credit = market_round2(players[buyer].credit - gross)
      set_player_stock(
        players,
        buyer,
        material,
        player_stock(players, buyer, material) + units,
      )
      set_player_stock(
        players,
        seller,
        material,
        player_stock(players, seller, material) - units,
      )
      players[seller].credit = market_round2(players[seller].credit + gross - fee)
      players[buyer].rep = (players[buyer].rep + units / 10000.0).min(1000.0)
      players[seller].rep = (players[seller].rep + units / 10000.0).min(1000.0)

      logs.push({
        player_id: players[buyer].id,
        material: material,
        side: "buy",
        units: units,
        price: trade_price,
        fee: 0.0,
      })
      logs.push({
        player_id: players[seller].id,
        material: material,
        side: "sell",
        units: units,
        price: trade_price,
        fee: fee,
      })
      orders[buy_index].amount = buy_amount - units
      orders[sell_index].amount = sell_amount - units
      filled = true
      last_price = trade_price
      fills = fills + 1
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
        let buyer = player_index(players, orders[index].owner_id)
        orders[index].amount = 0.0
        if buyer >= 0 {
          notices.push({
            player_id: players[buyer].id,
            text: "买入 " + name + " 失败：已被先到的买家买走",
            kind: "failed",
          })
        }
      }
      for index in sells {
        if orders[index].amount <= 0.0 || orders[index].price > last_price {
          continue
        }
        let seller = player_index(players, orders[index].owner_id)
        orders[index].amount = 0.0
        if seller >= 0 {
          notices.push({
            player_id: players[seller].id,
            text: "卖出 " + name + " 失败：已被先到的卖家卖出",
            kind: "failed",
          })
        }
      }
    }
  }

  let players_out : Array[Json] = []
  for player in players {
    let stock_out : Array[Json] = []
    for entry in player.stock {
      stock_out.push({ "material": entry.material, "amount": entry.amount })
    }
    players_out.push({
      "id": player.id,
      "credit": player.credit,
      "rep": player.rep,
      "stock": stock_out,
    })
  }
  let orders_out : Array[Json] = []
  for order in orders {
    if order.amount > 0.0 {
      orders_out.push({
        "id": order.id,
        "ownerId": order.owner_id,
        "side": order.side,
        "material": order.material,
        "price": order.price,
        "amount": order.amount,
        "createdAt": order.createdAt,
        "expiresAt": order.expiresAt,
        "escrow": order.escrow,
      })
    }
  }
  let logs_out : Array[Json] = []
  for log in logs {
    logs_out.push({
      "playerId": log.player_id,
      "material": log.material,
      "side": log.side,
      "units": log.units,
      "price": log.price,
      "fee": log.fee,
    })
  }
  let notices_out : Array[Json] = []
  for notice in notices {
    notices_out.push({
      "playerId": notice.player_id,
      "text": notice.text,
      "kind": notice.kind,
    })
  }

  let result : Json = {
    "fills": fills,
    "players": players_out,
    "orders": orders_out,
    "logs": logs_out,
    "notices": notices_out,
  }
  result.stringify()
}
